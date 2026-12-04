#!/usr/bin/env bash
# First-time setup (and safe to re-run) of Mergio's database on the VPS. As root:
#   bash /opt/mergio/src/deploy/db/setup.sh
#
# Copies this directory to /opt/mergio/db/stack (app deploys check out other commits in
# /opt/mergio/src; the database must not depend on that), creates /opt/mergio/db.env with
# random passwords if it doesn't exist, installs PgBouncer's settings and a TLS certificate,
# starts Postgres, gives PgBouncer the `mergio` user's password hash, starts PgBouncer, and
# installs the backup and certificate timers. Changes no data. Re-run it after changing files
# here.
set -euo pipefail

env_file=/opt/mergio/db.env
state=/opt/mergio/db
umask 077
mkdir -p "$state/tls"
chmod 700 "$state"

here=$(cd "$(dirname "$0")" && pwd)
stack="$state/stack"
if [ "$here" != "$stack" ]; then
  rm -rf "$stack.new"
  cp -r "$here" "$stack.new"
  rm -rf "$stack"
  mv "$stack.new" "$stack"
fi
cd "$stack"
chmod 755 init init/*.sh

random() { openssl rand -hex 24; }

if [ ! -f "$env_file" ]; then
  cat >"$env_file" <<EOF
# Mergio database (deploy/db). Root-only. Keep a copy of the passwords in your password manager.
POSTGRES_SUPERUSER_PASSWORD=$(random)
MERGIO_DB_PASSWORD=$(random)
# 127.0.0.1 = PgBouncer not reachable from outside. 0.0.0.0 once Vercel uses this database.
PGBOUNCER_BIND=127.0.0.1
DB_HOSTNAME=db.mergio.in
# Nginx Proxy Manager's certificates on the host: <its /etc/letsencrypt volume>/live
# (docker inspect <npm container> shows the volume). cert-sync.sh takes db.mergio.in's from here.
LETSENCRYPT_DIR=

# Off-site backups (backup.sh): BACKUP_TARGET=b2 (Backblaze B2) or r2 (Cloudflare R2).
# Empty = backups stay on this server only.
BACKUP_TARGET=
BACKUP_BUCKET=
# b2: the application key's keyID and applicationKey. r2: access key ID and secret access key.
BACKUP_KEY_ID=
BACKUP_KEY_SECRET=
# r2 only: the Cloudflare account ID.
R2_ACCOUNT_ID=
# Optional: encrypt backups before upload (file with a long passphrase; keep a copy elsewhere!).
BACKUP_PASSPHRASE_FILE=
# Optional: healthchecks.io ping URL, so you hear about backups that stop running.
HC_PING_URL=
EOF
  chmod 600 "$env_file"
  echo "Created $env_file with new passwords."
fi

install -m 600 pgbouncer.ini "$state/pgbouncer.ini"
bash ./cert-sync.sh --no-reload

compose() { docker compose --env-file "$env_file" "$@"; }

compose up -d postgres
echo -n "Waiting for Postgres"
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' mergio-postgres 2>/dev/null)" = healthy ] && break
  echo -n .; sleep 2
done
echo
[ "$(docker inspect -f '{{.State.Health.Status}}' mergio-postgres)" = healthy ] ||
  { echo "Postgres didn't become healthy: docker logs mergio-postgres" >&2; exit 1; }

# PgBouncer checks passwords against the same SCRAM hash Postgres stores (never the password).
hash=$(docker exec -u postgres mergio-postgres psql -Atqc "select rolpassword from pg_authid where rolname = 'mergio'")
case "$hash" in SCRAM-SHA-256*) ;; *) echo "No SCRAM password for role mergio." >&2; exit 1 ;; esac
printf '"mergio" "%s"\n' "$hash" >"$state/userlist.txt.new"
pgb_uid=$(docker run --rm --entrypoint id "$(sed -n 's|^ *image: *\(edoburu/pgbouncer:[^ ]*\).*|\1|p' compose.yaml)" -u)
chown "$pgb_uid" "$state/userlist.txt.new"
chmod 600 "$state/userlist.txt.new"
mv "$state/userlist.txt.new" "$state/userlist.txt"
chown "$pgb_uid" "$state/pgbouncer.ini"

compose up -d pgbouncer
docker kill -s HUP mergio-pgbouncer >/dev/null 2>&1 || true

install -m 644 systemd/mergio-db-*.service systemd/mergio-db-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now mergio-db-backup.timer mergio-db-cert.timer >/dev/null

compose ps
systemctl list-timers 'mergio-db-*' --no-pager
