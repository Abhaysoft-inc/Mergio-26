#!/usr/bin/env bash
# Gives PgBouncer a TLS certificate for $DB_HOSTNAME (db.mergio.in).
#
# The certificate comes from Nginx Proxy Manager, which renews it (Let's Encrypt): add any proxy
# host for db.mergio.in there with an SSL certificate (README). This copies it into
# /opt/mergio/db/tls when it changed and reloads PgBouncer. Runs daily (mergio-db-cert.timer).
# Until NPM has one, a self-signed certificate keeps PgBouncer running.
#   --no-reload   don't signal PgBouncer (used by setup.sh before it starts)
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
[ -f /opt/mergio/db.env ] && . /opt/mergio/db.env
host=${DB_HOSTNAME:-db.mergio.in}
# Nginx Proxy Manager's letsencrypt/live directory on the host, set in /opt/mergio/db.env.
le_dir=${LETSENCRYPT_DIR:-}
tls=/opt/mergio/db/tls
umask 077
mkdir -p "$tls"

found=""
[ -n "$le_dir" ] || echo "LETSENCRYPT_DIR is not set in /opt/mergio/db.env." >&2
for cert in ${le_dir:+"$le_dir"/*/fullchain.pem}; do
  [ -f "$cert" ] || continue
  # The certificate must name the host and stay valid for at least another day.
  if openssl x509 -in "$cert" -noout -ext subjectAltName 2>/dev/null | grep -q "DNS:$host\b" &&
    openssl x509 -in "$cert" -noout -checkend 86400 >/dev/null; then
    found=$(dirname "$cert")
    break
  fi
done

pgb_image=$(sed -n 's|^ *image: *\(edoburu/pgbouncer:[^ ]*\).*|\1|p' compose.yaml)
pgb_uid=$(docker run --rm --entrypoint id "$pgb_image" -u)

changed=no
if [ -n "$found" ]; then
  if ! cmp -s "$found/fullchain.pem" "$tls/fullchain.pem"; then
    cp -L "$found/fullchain.pem" "$tls/fullchain.pem.new"
    cp -L "$found/privkey.pem" "$tls/privkey.pem.new"
    mv "$tls/fullchain.pem.new" "$tls/fullchain.pem"
    mv "$tls/privkey.pem.new" "$tls/privkey.pem"
    changed=yes
    echo "Installed the Let's Encrypt certificate for $host from $found."
  fi
elif [ ! -f "$tls/fullchain.pem" ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 \
    -subj "/CN=$host" -addext "subjectAltName=DNS:$host" \
    -keyout "$tls/privkey.pem" -out "$tls/fullchain.pem" 2>/dev/null
  changed=yes
  echo "No certificate for $host in Nginx Proxy Manager yet: using a temporary self-signed one."
fi

chown -R "$pgb_uid" "$tls"
chmod 700 "$tls"
chmod 600 "$tls"/*.pem

if [ "$changed" = yes ] && [ "${1:-}" != --no-reload ]; then
  docker kill -s HUP mergio-pgbouncer >/dev/null 2>&1 && echo "PgBouncer reloaded." || true
fi
