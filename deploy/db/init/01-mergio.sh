#!/bin/bash
# Runs once, when the data volume is empty (first start). Creates the app's role and database.
# `mergio` owns the database (Prisma migrations need that) but is not a superuser.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres \
  --set=pw="$MERGIO_DB_PASSWORD" <<'SQL'
CREATE ROLE mergio LOGIN PASSWORD :'pw' CONNECTION LIMIT 80;
CREATE DATABASE mergio OWNER mergio;
REVOKE ALL ON DATABASE mergio FROM PUBLIC;
SQL

psql -v ON_ERROR_STOP=1 --username postgres --dbname mergio <<'SQL'
-- Owned by mergio, like on Supabase, so restores and migrations can use it.
ALTER SCHEMA public OWNER TO mergio;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- Query statistics (needs a superuser to create); readable by mergio.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
-- College search (trigram indexes); in public, as on Supabase.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
GRANT pg_read_all_stats TO mergio;
SQL
