#!/usr/bin/env bash
# Backs up Mergio's database: a pg_dump to /opt/mergio/backups/db (kept 7 days), checked, and
# copied off the server when BACKUP_TARGET is set in /opt/mergio/db.env:
#   b2  Backblaze B2      BACKUP_BUCKET, BACKUP_KEY_ID (keyID), BACKUP_KEY_SECRET (applicationKey)
#   r2  Cloudflare R2     the same, plus R2_ACCOUNT_ID
# Runs every 6 hours (mergio-db-backup.timer); by hand: bash backup.sh
#
# The bucket keeps copies as long as its lifecycle rule says (README: 30 days).
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
. /opt/mergio/db.env
dir=/opt/mergio/backups/db
umask 077
mkdir -p "$dir"

exec 9>/run/mergio-db-backup.lock
flock -n 9 || { echo "Another backup is running."; exit 0; }

# Wrong settings fail before the dump, and tell healthchecks.io.
settings_error() { echo "$1" >&2; [ -n "${HC_PING_URL:-}" ] && curl -fsS -m 10 -o /dev/null "$HC_PING_URL/fail" || true; exit 1; }
case "${BACKUP_TARGET:-}" in
  "") ;;
  b2 | r2)
    for var in BACKUP_BUCKET BACKUP_KEY_ID BACKUP_KEY_SECRET; do
      [ -n "${!var:-}" ] || settings_error "$var is not set in /opt/mergio/db.env."
    done
    [ "$BACKUP_TARGET" = b2 ] || [ -n "${R2_ACCOUNT_ID:-}" ] || settings_error "R2_ACCOUNT_ID is not set in /opt/mergio/db.env."
    ;;
  *) settings_error "BACKUP_TARGET must be b2, r2 or empty, not '$BACKUP_TARGET'." ;;
esac

ping_hc() { [ -n "${HC_PING_URL:-}" ] && curl -fsS -m 10 --retry 3 -o /dev/null "$HC_PING_URL$1" || true; }
trap 'ping_hc /fail' ERR
ping_hc /start

name="mergio-$(date -u +%Y%m%dT%H%MZ).dump"
docker exec -u postgres mergio-postgres pg_dump --dbname=mergio --format=custom >"$dir/$name.partial"
# A dump that can't be listed is broken: fail now rather than find out during a restore.
docker exec -i -u postgres mergio-postgres pg_restore --list >/dev/null <"$dir/$name.partial"
mv "$dir/$name.partial" "$dir/$name"
echo "Dumped $(du -h "$dir/$name" | cut -f1) to $dir/$name"

upload="$name"
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
    --symmetric --cipher-algo AES256 --output "$dir/$name.gpg" "$dir/$name"
  upload="$name.gpg"
fi

# rclone runs in a container; its settings go in through a file, so the keys never show up in
# the process list.
remote_settings() {
  case "$BACKUP_TARGET" in
    b2)
      printf 'RCLONE_CONFIG_REMOTE_TYPE=b2\nRCLONE_CONFIG_REMOTE_ACCOUNT=%s\nRCLONE_CONFIG_REMOTE_KEY=%s\n' \
        "$BACKUP_KEY_ID" "$BACKUP_KEY_SECRET"
      ;;
    r2)
      printf 'RCLONE_CONFIG_REMOTE_TYPE=s3\nRCLONE_CONFIG_REMOTE_PROVIDER=Cloudflare\nRCLONE_CONFIG_REMOTE_ENDPOINT=https://%s.r2.cloudflarestorage.com\nRCLONE_CONFIG_REMOTE_ACCESS_KEY_ID=%s\nRCLONE_CONFIG_REMOTE_SECRET_ACCESS_KEY=%s\nRCLONE_CONFIG_REMOTE_NO_CHECK_BUCKET=true\n' \
        "$R2_ACCOUNT_ID" "$BACKUP_KEY_ID" "$BACKUP_KEY_SECRET"
      ;;
  esac
}

if [ -n "${BACKUP_TARGET:-}" ]; then
  # copyto checks the upload against its checksum.
  docker run --rm -v "$dir:/data:ro" --env-file <(remote_settings) rclone/rclone:1.69 \
    copyto "/data/$upload" "remote:$BACKUP_BUCKET/postgres/$upload"
  echo "Uploaded to $BACKUP_TARGET:$BACKUP_BUCKET/postgres/$upload"
  [ "$upload" != "$name" ] && rm -f "$dir/$upload"
else
  echo "BACKUP_TARGET is not set: this backup stays on this server only."
fi

# Local copies: 7 days.
find "$dir" -name 'mergio-*.dump*' -mmin +10080 -delete
ping_hc ""
