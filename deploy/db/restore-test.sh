#!/usr/bin/env bash
# Proves a backup can be restored: loads it into a throwaway Postgres (no network, removed
# afterwards) and counts the rows of the main tables. Touches nothing else.
#   bash restore-test.sh                      the newest backup in /opt/mergio/backups/db
#   bash restore-test.sh /path/to/file.dump   a given one (decrypt .gpg files first)
set -euo pipefail

file=${1:-$(ls -1t /opt/mergio/backups/db/mergio-*.dump 2>/dev/null | head -n 1)}
[ -f "${file:-}" ] || { echo "No backup found." >&2; exit 1; }
echo "Restoring $file into a temporary database..."

name="mergio-restore-test-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$name" --network none -e POSTGRES_PASSWORD=x -e POSTGRES_DB=mergio \
  postgres:17-bookworm >/dev/null
for _ in $(seq 1 60); do
  docker exec "$name" pg_isready -U postgres -d mergio -q 2>/dev/null && break
  sleep 1
done
sleep 2

docker exec -i "$name" pg_restore -U postgres -d mergio --no-owner --no-privileges --exit-on-error <"$file"
docker exec "$name" psql -U postgres -d mergio -c \
  'select (select count(*) from "User") as users, (select count(*) from "Registration") as registrations,
          (select count(*) from "Project") as projects, (select count(*) from "PullRequest") as pull_requests,
          (select max(finished_at) from _prisma_migrations) as last_migration'
echo "Restore OK."
