#!/usr/bin/env bash
# Backs up Mergio's database: a pg_dump to /opt/mergio/backups/db (kept 7 days), checked, and
# copied to Cloudflare R2 if R2_* are set in /opt/mergio/db.env. Runs every 6 hours
# (mergio-db-backup.timer); by hand: bash backup.sh
#
# R2 keeps copies as long as the bucket's lifecycle rule says (README: 30 days).
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
. /opt/mergio/db.env
dir=/opt/mergio/backups/db
umask 077
mkdir -p "$dir"

exec 9>/run/mergio-db-backup.lock
flock -n 9 || { echo "Another backup is running."; exit 0; }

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

if [ -n "${R2_BUCKET:-}" ]; then
  docker run --rm \
    -v "$dir:/data:ro" \
    -e RCLONE_CONFIG_R2_TYPE=s3 \
    -e RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
    -e RCLONE_CONFIG_R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com" \
    -e RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
    -e RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
    -e RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true \
    rclone/rclone:1.69 copyto "/data/$upload" "r2:$R2_BUCKET/postgres/$upload" --s3-no-check-bucket
  echo "Uploaded to r2:$R2_BUCKET/postgres/$upload"
  [ "$upload" != "$name" ] && rm -f "$dir/$upload"
else
  echo "R2_BUCKET is not set: this backup stays on this server only."
fi

# Local copies: 7 days.
find "$dir" -name 'mergio-*.dump*' -mmin +10080 -delete
ping_hc ""
