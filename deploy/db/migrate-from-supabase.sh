#!/usr/bin/env bash
# Copies Mergio's data from Supabase into the VPS database, then compares every table's row
# count between the two. Supabase is only read.
#
#   bash migrate-from-supabase.sh            refuses if the VPS database already has tables
#   bash migrate-from-supabase.sh --replace  empties the VPS database's public schema first
#
# Source: SOURCE_URL, or DIRECT_URL from /opt/mergio/backend.env while that still points to
# Supabase (the session pooler, port 5432). Only the public schema is copied; Supabase's own
# schemas (auth, storage, ...) are not used by Mergio.
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
. /opt/mergio/db.env
src=${SOURCE_URL:-$(sed -n 's/^DIRECT_URL=//p' /opt/mergio/backend.env | head -n 1 | tr -d "\"'")}
case "$src" in
  *supabase.com*) ;;
  *) echo "The source isn't Supabase. Set SOURCE_URL=postgresql://... to copy from it." >&2; exit 1 ;;
esac

dir=/opt/mergio/backups/db
umask 077
mkdir -p "$dir"
dump="$dir/supabase-$(date -u +%Y%m%dT%H%MZ).dump"
image=postgres:17-bookworm
# Connection details go in through --env-file, so they never show up in `ps`.
on_vps() { docker run --rm -i --network mergio-db --env-file <(printf 'PGPASSWORD=%s\n' "$MERGIO_DB_PASSWORD") -v "$dir:/work" "$image" "$@"; }
on_src() { docker run --rm -i --env-file <(printf 'SRC=%s\n' "$src") "$image" "$@"; }
as_super() { docker exec -i -u postgres mergio-postgres psql -v ON_ERROR_STOP=1 -Atq -d mergio "$@"; }

tables=$(as_super -c "select count(*) from pg_tables where schemaname = 'public'")
if [ "$tables" != 0 ] && [ "${1:-}" != --replace ]; then
  echo "The VPS database already has $tables tables. Run with --replace to overwrite them." >&2
  exit 1
fi

echo "1/4 Dumping Supabase (public schema)..."
on_src sh -c 'pg_dump "$SRC" --schema=public --format=custom --no-owner --no-privileges' >"$dump.partial"
mv "$dump.partial" "$dump"
echo "    $(du -h "$dump" | cut -f1) in $dump"

echo "2/4 Preparing the VPS database..."
as_super <<'SQL'
DROP SCHEMA public CASCADE;
CREATE SCHEMA public AUTHORIZATION mergio;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE EXTENSION pg_trgm;
CREATE EXTENSION pg_stat_statements;
SQL

echo "3/4 Restoring..."
# Skip what already exists (the schema) and Supabase-only bits (row-level security policies for
# its API roles, extensions living in its `extensions` schema).
name=$(basename "$dump")
on_vps sh -c "pg_restore --list /work/$name" |
  grep -vE ' SCHEMA - public | COMMENT - SCHEMA public| EXTENSION | POLICY | ROW SECURITY ' >"$dir/$name.list"
on_vps pg_restore -h mergio-postgres -U mergio -d mergio --no-owner --no-privileges --exit-on-error \
  --use-list "/work/$name.list" "/work/$name"
rm -f "$dir/$name.list"
as_super -c "ANALYZE"

echo "4/4 Comparing row counts..."
count_sql="select table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text
           from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"
on_src sh -c 'psql "$SRC" -Atq -f -' <<<"$count_sql;" >"$dir/counts-source.txt"
on_vps psql -h mergio-postgres -U mergio -d mergio -Atqc "$count_sql" >"$dir/counts-vps.txt"
if diff -u "$dir/counts-source.txt" "$dir/counts-vps.txt"; then
  echo "    All $(wc -l <"$dir/counts-vps.txt") tables match."
  rm -f "$dir/counts-source.txt" "$dir/counts-vps.txt"
else
  echo "Row counts differ (above). Rows written to Supabase during the copy explain small differences." >&2
  exit 1
fi
