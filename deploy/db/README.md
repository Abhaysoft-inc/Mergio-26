# Mergio's database on the VPS

Postgres 17 runs on the VPS (Mumbai), next to the backend, instead of on Supabase (Sydney).
Every query used to cross India–Sydney (~360 ms from the VPS, ~200 ms from Vercel in the US);
from the backend it now takes ~0.3 ms, and from Vercel in Mumbai (`bom1`) a few ms.

```
Vercel (bom1) ──TLS──► db.mergio.in:6432  PgBouncer ─┐
                                                     ├─► mergio-postgres:5432 (internal network mergio-db)
mergio-backend, mergio-super-admin, migrate ─────────┘
```

| What | Where |
| --- | --- |
| Compose project `mergio-db` | installed copy in `/opt/mergio/db/stack` (from this directory) |
| Passwords, backup keys, settings | `/opt/mergio/db.env` (root only) |
| PgBouncer settings, password hash, TLS certificate | `/opt/mergio/db/` |
| Data | Docker volume `mergio-db_pgdata` |
| Backups | `/opt/mergio/backups/db` (7 days) and Backblaze B2 (30 days) |

App deploys (`deploy/compose.yaml`) never restart the database. Postgres has no host port: the
apps on the server reach it on the internal `mergio-db` network. PgBouncer is the only way in
from outside; it requires TLS and knows only the `mergio` user (not the superuser).

## Setup

As root on the server (safe to re-run; it changes no data):

```sh
bash /opt/mergio/src/deploy/db/setup.sh
```

It copies this directory to `/opt/mergio/db/stack`, creates `/opt/mergio/db.env` with random
passwords, starts Postgres and PgBouncer, and installs two timers: backups every 6 hours and a
daily certificate check. Re-run it after changing files here.

Day to day, from `/opt/mergio/db/stack`:

```sh
docker compose --env-file /opt/mergio/db.env ps
docker compose --env-file /opt/mergio/db.env logs -f postgres
docker exec -it -u postgres mergio-postgres psql -d mergio     # SQL shell (superuser)
```

## Connection strings

| Used by | `DATABASE_URL` |
| --- | --- |
| Backend, console (`/opt/mergio/*.env`, also `DIRECT_URL`) | `postgresql://mergio:<MERGIO_DB_PASSWORD>@mergio-postgres:5432/mergio` |
| Web app on Vercel | `postgresql://mergio:<MERGIO_DB_PASSWORD>@db.mergio.in:6432/mergio?sslmode=verify-full` |

## Opening it to Vercel

1. **DNS** (BigRock): A record `db.mergio.in` → the server's IP.
2. **Certificate**: Nginx Proxy Manager → SSL Certificates → Add SSL Certificate → Let's Encrypt,
   domain `db.mergio.in`. NPM renews it; the daily timer copies it to PgBouncer from
   `LETSENCRYPT_DIR` in `/opt/mergio/db.env` (NPM's `/etc/letsencrypt` volume + `/live`). Right away:
   `bash /opt/mergio/db/stack/cert-sync.sh` → "Installed the Let's Encrypt certificate".
3. **Oracle Cloud**: the instance's VCN → Security List (or NSG) → Add Ingress Rule: source
   `0.0.0.0/0`, TCP, destination port `6432`. (Docker publishes the port itself; `ufw` doesn't
   apply to it.)
4. `/opt/mergio/db.env`: `PGBOUNCER_BIND=0.0.0.0`, then
   `cd /opt/mergio/db/stack && docker compose --env-file /opt/mergio/db.env up -d pgbouncer`.

## Moving from Supabase

`migrate-from-supabase.sh` copies the public schema from Supabase (read only) and compares the
row count of every table. Supabase stays as it is: switching back is changing the URLs back.

1. Vercel → project → Settings:
   - Environment Variables (Production): `DATABASE_URL` (and `DIRECT_URL`, if set) → the Vercel
     string above. Don't redeploy yet.
   - Functions → Function Region → **Mumbai (bom1)**.
2. On the server: `docker stop mergio-backend` (the worker stops writing).
3. `bash /opt/mergio/db/stack/migrate-from-supabase.sh --replace` → "All 36 tables match."
4. In `/opt/mergio/backend.env` and `/opt/mergio/super-admin.env`: `DATABASE_URL` and
   `DIRECT_URL` → the server string above. Then restart both on the running version:
   ```sh
   cd /opt/mergio/src/deploy
   tag=$(docker inspect mergio-super-admin --format '{{.Config.Image}}' | cut -d: -f2)
   MERGIO_TAG=$tag docker compose up -d --no-build --force-recreate backend super-admin
   ```
5. Vercel → Deployments → Redeploy (production). Check sign-in, the dashboard, admin.mergio.in,
   and `https://api.mergio.in/health`.
6. Keep the Supabase project for a week, then pause it.

Sign-ups made on Vercel between steps 3 and 5 still go to Supabase; keep that window short.

## Backups (Backblaze B2)

`backup.sh` runs every 6 hours (`systemctl list-timers 'mergio-db-*'`): a `pg_dump`, checked
with `pg_restore --list`, kept 7 days in `/opt/mergio/backups/db`, and copied off the server.
`BACKUP_TARGET` in `/opt/mergio/db.env` says where: `b2` (Backblaze B2, free up to 10 GB) or
`r2` (Cloudflare R2). Empty: on this server only.

1. backblaze.com → sign up for **B2 Cloud Storage**.
2. Buckets → **Create a Bucket**: a name such as `mergio-db-backups-<something random>` (names are
   unique across all of B2), **Private**, default encryption on.
3. The bucket → **Lifecycle Settings** → custom rule: file name prefix `postgres/`, hide files
   **30** days after uploading, delete **1** day after hiding.
4. The bucket → **Object Lock** → Enable, default retention **Governance, 30 days**. Every backup
   then stays for at least 30 days whatever happens on this server: its key can hide a file
   (Browse Files → show hidden → unhide it), but nobody can delete a locked version, not even
   the lifecycle rule, until it is 30 days old. Applies to files uploaded after enabling it.
5. A key for the server that can't delete: **only this bucket**, capabilities `listBuckets`,
   `listFiles`, `readFiles`, `writeFiles` (the web form's "Read and Write" also allows deleting;
   use the B2 CLI `b2 key create --bucket <bucket> mergio-vps-backups
   listBuckets,listFiles,readFiles,writeFiles` or the `b2_create_key` API). Copy the
   **keyID** and **applicationKey** (shown once). Never put the master key on the server.
6. In `/opt/mergio/db.env`:
   ```sh
   BACKUP_TARGET=b2
   BACKUP_BUCKET=<the bucket name>
   BACKUP_KEY_ID=<keyID>
   BACKUP_KEY_SECRET=<applicationKey>
   ```
7. Optional, recommended: encrypt before upload.
   `openssl rand -base64 48 > /opt/mergio/db/backup-passphrase && chmod 600 /opt/mergio/db/backup-passphrase`,
   set `BACKUP_PASSPHRASE_FILE=/opt/mergio/db/backup-passphrase`, and save the passphrase in your
   password manager: without it the off-site copies can't be read.
8. Optional: a free check on healthchecks.io (period 6 h, grace 1 h); its ping URL in
   `HC_PING_URL` emails you if backups stop.
9. Test: `bash /opt/mergio/db/stack/backup.sh` → "Uploaded to b2:<bucket>/postgres/…".

Cloudflare R2 instead: create a bucket and an **Object Read & Write** API token for it, add a
lifecycle rule (prefix `postgres/`, delete after 30 days), and set `BACKUP_TARGET=r2`,
`BACKUP_BUCKET`, `BACKUP_KEY_ID` (access key ID), `BACKUP_KEY_SECRET` (secret access key) and
`R2_ACCOUNT_ID`.

**Restore test** (a throwaway database; touches nothing): `bash /opt/mergio/db/stack/restore-test.sh`.
Do it after setting up the off-site copy and then monthly.

**Restoring for real** (data loss): stop the apps (`docker stop mergio-backend
mergio-super-admin`), take the dump (from B2: the bucket → Browse Files → download; `gpg -d file.gpg > file.dump` if
encrypted), then

```sh
docker exec -u postgres mergio-postgres psql -c "DROP DATABASE mergio WITH (FORCE)" -c "CREATE DATABASE mergio OWNER mergio"
docker exec -i -u postgres mergio-postgres pg_restore -d mergio --exit-on-error < file.dump
```

and start the apps again.

## Keeping the server healthy

- Limits: Postgres 2 GB / 2 cores (and the kernel kills other processes before it when memory
  runs out), PgBouncer 128 MB, backend 768 MB, console 512 MB. Container logs are capped at
  30 MB each.
- PgBouncer turns up to 500 client connections into at most 40 to Postgres; a query waits at
  most 30 s for a connection and runs at most 60 s. Postgres ends transactions left idle for a
  minute.
- Queries over 500 ms are logged (`docker logs mergio-postgres`); the slowest overall:
  `select calls, mean_exec_time, query from pg_stat_statements order by total_exec_time desc limit 10;`
- Backups run at low CPU and disk priority.
- The server has 4 GB of swap (`vm.swappiness=10`) so a memory spike slows things down instead
  of killing processes.
