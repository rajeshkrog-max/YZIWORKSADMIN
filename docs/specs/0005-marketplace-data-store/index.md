# 0005. PostgreSQL as the marketplace system of record

**Date**: 2026-11-27
**Amended**: 2026-11-28 (backups: one encrypted dump a day into a locked R2 folder replaces continuous WAL archiving and the vault Worker; see *Build plan*, slice 5, and `rationale.md`)
**Status**: In Progress

## Summary

All marketplace records (accounts and roles, profiles, employers, opportunities, tags, applications, assessments, engagements and their history) live in PostgreSQL 18 on the BigRock server, reached through Prisma 7. Postgres was chosen so the core data never has to move again: it already covers search, distance search for hyperlocal work (PostGIS), AI matching (pgvector) and job queues, so later tools are added beside it instead of replacing it. Once a day the server dumps the database, encrypts it with a public key (only you hold the private key), and uploads it to a private R2 folder under a 14 day lock, so someone who breaks into the server can neither erase the last 14 days of those R2 copies nor read them (the live database and the plain copies on the server itself stay readable to them). At worst a day of marketplace data is lost, and you can restore any night of the last 35 days. The Sera Interview keeps its JSON files untouched, and the backend keeps serving Sera even when the database is down.

## Requirements

**User stories**:
- As the YZI engineering owner, I want one durable, searchable database for every marketplace record, so features 14 to 38 build on it without a later data migration.
- As the business, I want to lose at most a day of marketplace data if the server dies or is broken into, and to roll back to any night of the last 35 days (owner's choice on 28 Nov: a 24 hour target everywhere is enough for the pilot).
- As a Sera candidate, I want my live interview to keep working whatever happens to the marketplace database.

**Acceptance criteria**:
- **AC-1**: PostgreSQL 18 (PGDG packages) runs on BigRock with database `yzi_marketplace`, the extensions `vector`, `pg_trgm`, `postgis`, `citext`, `unaccent`, `btree_gist` and `pg_stat_statements` created in it, and it accepts connections on the local unix socket only (no TCP port is open).
- **AC-2**: The backend connects as role `yzi_app` over the socket with no password. `yzi_app` can select, insert, update and delete rows, and any `CREATE`, `ALTER`, `DROP` or `TRUNCATE` it attempts fails with a permission error.
- **AC-3**: Every deploy (not only when the lockfile changes) applies pending migrations with `prisma migrate deploy` as role `yzi_owner`, after the live interview guard and immediately before the restart. A failing migration stops the deploy before the restart; the running process keeps serving (rule 7 keeps a crash restart onto the new files safe). Running the deploy again after any abort is a no op for migrations already applied. The recovery from a failed migration is written in `ops/postgres/RUNBOOK.md`.
- **AC-4**: A marker row written before a backend restart, a Postgres restart, a server reboot and a deploy is still there, unchanged, after each.
- **AC-5** (amended 28 Nov): Once a day, inside the nightly `yzi-backup` run (21:30 UTC), the server uploads `yzi_marketplace` to the private R2 bucket `yzi-pg-backup` as one file, `dumps/yzi_marketplace-<YYYYMMDD>T<HH>Z-<8 hex>.dump.age`: the same `pg_dump` custom format file that passed the AC-7 test read, encrypted with `age` to the owner's public key, sent with a create only put (`If-None-Match: *`) whose body hash R2 checks (`x-amz-content-sha256`). The lock rule `dumps` (prefix `dumps/`, 14 days) and the lifecycle rule `dumps` (prefix `dumps/`, delete after 35 days) are on the bucket. With the server's token, deleting or replacing a dump younger than 14 days is refused, and uploading to any other bucket is refused. The server holds only the public key, so it cannot decrypt any dump. Continuous WAL archiving is off (`archive_mode = off`); pgBackRest, its timers, its config and its R2 data are removed; the vault Worker `yzi-pg-vault` and the bucket `yzi-pg-vault` are deleted. Any failure of the step (dump, test read, encryption, a missing key or config file, or an upload that never gets a 200) writes a `fail` line to the upload status and marks the nightly run failed, so `yzi-health` warns.
- **AC-6** (amended 28 Nov): The routine restore drill runs on the healthy server with a read only R2 token and the `age` private key typed in from the password manager (never read from the server); after a break in it runs only on a freshly rebuilt server, never the compromised one. `--list` shows every dump in `dumps/` with its size and R2 upload time; `--dump <key>` downloads that dump, decrypts it, restores it with `pg_restore --no-owner --no-privileges --exit-on-error` into a scratch database in a scratch cluster (port 5433, its own socket directory) and compares the marker rows: rows written before the start of the hour in the dump's key are present, rows written after its R2 upload time are absent, and rows in between (the dump was running) are listed but not judged. With no live database (a rebuilt machine), or a dump that has no `store_check` table, it skips the comparison and says so. The keys live only on tmpfs (`/run`); the scratch cluster, the download and the key file are deleted when the drill ends, whatever happens. The evidence (dump key, commands, row counts) is recorded in `verify.md` beside this spec.
- **AC-7**: The nightly `yzi-backup` set contains a `pg_dump` custom format file of `yzi_marketplace` that passes `pg_restore --list`, and a restore of one such file into a scratch database has been tried and recorded in `verify.md`.
- **AC-8** (amended 28 Nov): The `age` private key and the read only R2 token for restores are in the owner's password manager, outside the server, before the first dump is called done. The server holds only the `age` public key (`/etc/yzi/pg-dump.age.pub`) and an upload token that is **Object Read & Write on `yzi-pg-backup` only** (never an Admin token, so it cannot remove the lock), proven by a read of a missing key in `yzi-sera-storage` answering 403, not 404. The old account wide token (access key id `33d18164…`, pgBackRest's key) is deleted once pgBackRest is retired (task 21), not before.
- **AC-9**: With Postgres stopped or unreachable, the backend starts and keeps serving Sera, the website forms and health; every marketplace endpoint answers `503 {"error":"marketplace_unavailable"}`; `/api/sera/health` reports `"db":"down"` and still answers at once (it never waits on the database, so `yzi-health` never restarts the backend because Postgres is down). When Postgres returns, marketplace endpoints work again without a backend restart. Proven against a really stopped Postgres on the server, not only in tests.
- **AC-10**: The Sera Interview store is untouched: `server/store.js` and `server/data/` are unchanged, every existing test passes unchanged, and `npm run smoke` passes after the deploy.
- **AC-11**: `npm test` runs the database tests offline on Windows with no Postgres installed: PGlite in process, served by `@electric-sql/pglite-socket`, reached through the same `@prisma/adapter-pg` as production, with every migration applied to a fresh database per test file. A fresh checkout needs no manual step (`pretest` runs `db:generate`).
- **AC-12** (amended 28 Nov): `yzi-health` warns when Postgres is down; when available memory is under 300 MB; when the last dump upload failed; when the last successful upload is older than 26 hours (one day plus room for a slow run) or never happened; or when the newest uploaded dump, named in the upload status file, is not in R2 (a `HEAD` of its key, at most every 6 hours, does not answer 200). The archiver checks are gone with archiving, so the old "archive stale" warning (which also misfired on an idle Postgres 18, see `rationale.md`) is gone too.
- **AC-13**: Bind parameters and query text never reach logs: the Prisma client logs `warn` and `error` only (never queries), the app logs only the error code and model name of a database error, and Postgres runs with `log_parameter_max_length = 0`, `log_parameter_max_length_on_error = 0` and `log_error_verbosity = terse`. (Postgres can still log a constraint's key in `DETAIL` for some errors; the server log is root readable only and never leaves the server.)

## Decision

**Chosen option**: PostgreSQL 18 on the BigRock VPS, with Prisma 7, pgvector and PostGIS, a nightly `age` encrypted `pg_dump` uploaded into a locked R2 folder, and PGlite for tests (rationale: [rationale.md](rationale.md); the 28 Nov amendment replaced pgBackRest continuous archiving and the vault Worker).

Marketplace data lives in one Postgres database on the existing server; Sera stays on its JSON files. Backups aim at 24 hours: at most a day lost, in any failure including a break in.

**Implementation skills**: `prisma-cli` (`prisma/skills`, `.claude/skills/prisma-cli/`) · `prisma-client-api` (`prisma/skills`, `.claude/skills/prisma-client-api/`) · `prisma-upgrade-v7` (`prisma/skills`, `.claude/skills/prisma-upgrade-v7/`) · `prisma-driver-adapter-implementation` (`prisma/skills`, `.claude/skills/prisma-driver-adapter-implementation/`) · `prisma-database-setup` (`prisma/skills`, `.claude/skills/prisma-database-setup/`) · `postgis` (`postgis/postgis`, `.claude/skills/postgis/`)

## Rationale

Reasoning, the options compared and the references: see [rationale.md](rationale.md).

## Proposed stack

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node 24, ES modules, plain `node:http` (unchanged) | Already running locally and in production. |
| Primary database | PostgreSQL 18 from the PGDG apt repo, on BigRock (Ubuntu 22.04, 2 vCPU, 3.8 GB) | Relational, grows into search, geo, vectors and queues without moving data; free and in India on your own server. |
| Query layer | Prisma 7 (`prisma`, `@prisma/client`, `@prisma/adapter-pg` over `pg`) | Your pick: typed models and Prisma Migrate for everyday reads and writes. |
| Migrations | Prisma Migrate: `migrate dev` to author, `migrate deploy` in the deploy as `yzi_owner` | Reviewable SQL files in git, applied once, in order. |
| Record IDs | UUID v7 made in Node by Prisma, `@default(uuid(7)) @db.Uuid` | Time ordered, safe in URLs, same in PGlite and Postgres 18. |
| Vectors (AI matching) | `pgvector` in the same database | Filters plus similarity in one query; consent withdrawal applies at once; one backup. |
| Keyword search | Postgres full text search plus `pg_trgm` and `unaccent` | Built in first; a search engine can be fed from Postgres later. |
| Geo (hyperlocal) | `postgis` | Real distance and area queries. |
| Other extensions | `citext` (case insensitive emails), `btree_gist` (no overlapping bookings), `pg_stat_statements` (slow query view) | Cheap now, needed by features 15, 36 and operations. |
| Backup (amended 28 Nov) | Nightly `pg_dump -Fc` inside the existing `yzi-backup` run, encrypted with `age` (apt package `age`, a small standard file encryption tool) to the owner's public key, uploaded create only to `yzi-pg-backup` under `dumps/` through `ops/postgres/r2.sh` (curl with SigV4, already on the server); `archive_mode = off` | One file a day, so recovery is "download, decrypt, `pg_restore`". At most a day lost, which the owner chose on 28 Nov. Nothing else to run or watch. |
| Off site store (amended 28 Nov) | Private R2 bucket `yzi-pg-backup`; lock rule `dumps` (prefix `dumps/`, 14 days) and lifecycle rule `dumps` (delete after 35 days); an upload token that is Object Read & Write on this bucket only | A finished dump never changes, so its folder can be locked (pgBackRest's could not). The server's token can add files but cannot delete or replace a locked dump, and cannot remove the lock, so a stolen server cannot erase the last 14 days. |
| Encryption keys | `age` key pair made on the owner's computer (`age-keygen`); public key on the server, private key only in the password manager | A stolen server cannot read any backup, old or new. |
| Local copy | The plain dump also stays in the nightly `yzi-backup` set on the server (14 sets) | A fast restore when the server itself is fine; `pull-yzivps-backup.sh` brings it home. |
| Tests | PGlite 0.6 (it runs Postgres 19.0, checked with `SHOW server_version` on 27 Nov) (`@electric-sql/pglite` with the `pg_trgm` and `citext` contrib extensions) served by `@electric-sql/pglite-socket`, one instance per test file on port 0, pool `max: 1` | Offline, nothing to install, same Prisma adapter as production. `vector` and PostGIS are added to the test harness by the first feature whose tests use them (18, 23, 35). |
| Observability | `yzi-health` checks, `pg_stat_statements`, `log_min_duration_statement = 500` | Uses the health timer you already run. |
| Files | Cloudflare R2 (unchanged); Postgres stores only object keys | Files never go in the database. |
| Sera store | JSON files in `server/data/` (unchanged) | Live product; the scope says do not touch it. |

### Rules every marketplace table follows (feature 14 onward)

1. One database `yzi_marketplace`, schema `public`. Prisma models in PascalCase, mapped to snake_case plural tables (`@@map`) and snake_case columns (`@map`).
2. Every table has `id uuid` primary key `@default(uuid(7))`, `created_at timestamptz` default `now()`, and `updated_at timestamptz` (`@updatedAt`) when rows change. Times are stored in UTC; the browser formats them in IST.
3. Money is an integer number of paise. Never a float.
4. Writes go through the Prisma client so IDs and `updated_at` are always set. Raw SQL is for reads Prisma cannot express (full text, `pg_trgm`, vectors, PostGIS, reports), and only through the `$queryRaw` tagged template. `$queryRawUnsafe` and `$executeRawUnsafe` are banned (ESLint `no-restricted-properties`).
5. Writes that touch more than one row run in `prisma.$transaction`. Uniqueness is a database constraint (for example one application per person per opportunity); the repository maps Prisma error `P2002` to `409`.
6. Migrations must be valid on Postgres 18 (production) and 19 (PGlite 0.6 runs 19.0). Production is the older of the two, so nothing that is new in 19 may appear in a migration: a 19 only feature passes the tests and then fails on the server. Check the Postgres 19 release notes when a migration uses anything recent. IDs still come from Prisma (rule 2), not from the database's `uuidv7()`.
7. Migrations expand, then contract: each one must keep the currently running code working, because it runs before the restart. Never edit an applied migration; add a new one.
8. Extensions are created by provisioning as the `postgres` superuser, never by a migration. Migrations may use them. Columns of extension types (`vector(n)`, PostGIS `geography`) are `Unsupported(...)` in the schema, and their migrations are written or edited by hand. The shadow database used by `migrate dev` is a PGlite created with the needed extensions already loaded. Run `prisma migrate diff` once after the first such column to confirm there is no false drift.
9. Code layout: `prisma/schema.prisma` and `prisma/migrations/`; `prisma.config.ts` (Prisma 7 reads it itself, so it does not need a build step); `server/db/client.js` (one lazy client per process); `server/db/<area>.js` repositories that take the client as a parameter; pure marketplace logic without database access in `netlify/lib/marketplace/*` (the AGENTS.md rule); the generated client in `server/db/generated/` (gitignored). The generator is `provider = "prisma-client"`, `output = "../server/db/generated"`, `moduleFormat = "esm"`. `npm run db:generate` runs from `pretest` and from the deploy script before upload, and the generated folder ships with the other runtime files.
10. In tests, the pool has one connection: never run a query outside an interactive `$transaction` while that transaction is open (it would wait forever).

### Server settings (`ops/postgres/conf.d/yzi.conf`)

| Setting | Value | Why |
|---|---|---|
| `listen_addresses` | `''` | Socket only, nothing on the network. |
| `max_connections` | `20` | App pool 10, migrate, health, dump and backups; little memory on a 3.8 GB server. |
| `shared_buffers` / `effective_cache_size` | `512MB` / `1536MB` | Fits beside MariaDB, Apache and two Node apps in 3.8 GB. |
| `work_mem` / `maintenance_work_mem` | `8MB` / `128MB` | Safe for many small queries. |
| `wal_level` / `archive_mode` (amended 28 Nov) | `replica` / `off`; no `archive_timeout` or `archive_command` | No continuous archive: the nightly dump is the backup. Turning `archive_mode` off needs a Postgres restart (quiet window). `archive_mode = on` with an empty command would keep every WAL file forever, so it must be `off`. |
| `shared_preload_libraries` | `pg_stat_statements` | Slow query view. |
| `log_min_duration_statement` | `500` | Logs slow statements only. |
| `log_parameter_max_length`, `log_parameter_max_length_on_error`, `log_error_verbosity` | `0`, `0`, `terse` | Keep personal data out of logs (AC-13). |
| `timezone` | `UTC` | One clock for every record. |

### Access (`pg_hba.conf`, `pg_ident.conf`, roles)

- `yzi_owner`: owns the schema and every table; used only by `prisma migrate deploy`. Reached by the OS user `yzimigrate` (no login shell), through peer auth with an ident map.
- `yzi_app`: `LOGIN`, `CONNECT` on `yzi_marketplace`, `USAGE` on `public`, `SELECT, INSERT, UPDATE, DELETE` on all tables and `USAGE, SELECT` on sequences through `ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner`. Reached by the OS user `yzi` (the backend service).
- `pg_ident.conf` map `yzi`: `yzi → yzi_app`, `yzimigrate → yzi_owner`. `pg_hba.conf`: `local yzi_marketplace yzi_app,yzi_owner peer map=yzi`, `local all postgres peer`, nothing else.
- `REVOKE ALL ON _prisma_migrations FROM yzi_app`, run by the deploy right after every `migrate deploy` (as `yzimigrate`), so the app can never touch migration history. Feature 14 may also revoke `UPDATE` and `DELETE` from `yzi_app` on history tables.
- How `yzimigrate` runs Prisma: the deploy runs, as root on the server, `cd /home/yzi/yzi-backend && sudo -u yzimigrate env HOME=/tmp CHECKPOINT_DISABLE=1 PATH=/opt/node/bin:/usr/bin:/bin MARKETPLACE_MIGRATE_URL="$MIGRATE_URL" node_modules/.bin/prisma migrate deploy`, where `MIGRATE_URL` defaults to `postgresql://yzi_owner@localhost/yzi_marketplace?host=/var/run/postgresql`. The URL is passed inline (it holds no secret), so `yzimigrate` never reads `.env`.
- How `yzimigrate` reaches the app: by ACL (access control list, a per user permission on a file), **not** by group `yzi`, because that group can read `/home/yzi/backups` (old `.env` copies) and other apps' data. `ops/postgres/provision.sh` installs the `acl` package and sets: `u:yzimigrate:--x` on `/home/yzi` (pass through, cannot list); `u:yzimigrate:r-x` on `/home/yzi/yzi-backend`; an explicit `u:yzimigrate:---` on every other entry in `/home/yzi` (a named user entry beats the "others" bits, so a sibling with open "others" bits stays closed); `chmod o-rwx` on `server/data`; and it stops unless `.env` is mode `600`. `yzimigrate` is a system user with no shell and no home. A folder added to `/home/yzi` later gets no deny entry until provisioning runs again.
- Root jobs (`yzi-backup`'s dump, `yzi-health`'s queries) connect with `sudo -u postgres`; dump files are written with `umask 077`.

### Behaviour when the database is down (`server/db/client.js`)

- The client is created on the first marketplace request, not at startup, and the generated client is loaded with `await import()` inside that lazy getter (never a static import in `server/index.js`), so a missing generated folder or a broken database never stops the backend.
- Build a `pg.Pool` yourself (`max 10`, `connectionTimeoutMillis 2000`, `idleTimeoutMillis 30000`), attach an `error` listener so an idle connection drop is logged and never crashes the process, and pass that pool to `PrismaPg`. The first request after a Postgres restart may still fail once; that is accepted.
- Marketplace routes classify an error as "database unavailable" by an allowlist checked on the error and its `cause` chain: codes `ECONNREFUSED`, `ENOENT`, `ECONNRESET`, `ETIMEDOUT`, Postgres SQLSTATE `57P01`, `57P03` and any `08xxx`, Prisma `P1001`, `P1017`, and the pool's connection timeout. Those answer `503 {"error":"marketplace_unavailable"}`; everything else follows the normal error path. Prisma 7 with an adapter may wrap these in a `DriverAdapterError`, so the classifier is tested against a really stopped Postgres on the server.
- Health never touches the database itself: a background check every 5 s (`SELECT 1`, 1 s timeout) updates a cached value that starts at `down`, and `/api/sera/health` returns that value synchronously.
- `MARKETPLACE_DATABASE_URL` unset: no background check runs, marketplace routes answer 503, health shows `"db":"off"`.

### API surface (this spec only)

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/sera/health` (existing) | GET | none | adds `"db": "up" \| "down" \| "off"` beside the current fields | none | none (always 200) |
| any `/api/marketplace/*` (features 15 onward) | any | per feature | per feature | per feature 15 | `503 marketplace_unavailable` when the database is unreachable |

### Value sourcing

| Action | Value produced or displayed | Source |
|---|---|---|
| Health | `db` | The cached result of the background `SELECT 1` (every 5 s, 1 s timeout, starts `down`); `off` when `MARKETPLACE_DATABASE_URL` is unset |
| Any marketplace route | 503 decision | The connection error classes listed above |
| Backend connection | Database, role, socket path | `MARKETPLACE_DATABASE_URL` in the server `.env` |
| Migrations | Owner connection | `MARKETPLACE_MIGRATE_URL`, passed inline by the deploy command and read by `prisma.config.ts` |
| Marker row (AC-4, AC-6) | `id`, `note`, `created_at` | Table `store_check` (model `StoreCheck`) from the first migration. The operator inserts it on the server with `sudo -u yzi psql "$MARKETPLACE_DATABASE_URL" -c "INSERT INTO store_check (id, note) VALUES (gen_random_uuid(), '<note>')"` (an ops only row, so a v4 ID is fine) |
| Dump upload (AC-5) | The file uploaded | One `pg_dump -Fc yzi_marketplace` (as `postgres`) written with `umask 077` into the nightly set and test read with `pg_restore --list` (AC-7); then that same file is encrypted with `age -R /etc/yzi/pg-dump.age.pub` and uploaded. The `.age` copy is deleted after a successful upload; the plain dump stays in the set |
| Dump upload (AC-5) | Object key | `dumps/yzi_marketplace-<YYYYMMDD>T<HH>Z-<8 hex>.dump.age`: the UTC date and hour taken once, just before `pg_dump` starts, plus 8 random hex characters (`openssl rand -hex 4`), so no name can be planted in advance and a rerun in the same hour gets a new key |
| Dump upload (AC-5) | Never replace, and retries | `r2.sh` `PUT` with `-H 'If-None-Match: *'` and `--data-binary @file` (curl 7.81 signs that body's hash; never `-T`). The body hash goes in `x-amz-content-sha256`, which R2 checks. A 5xx or no answer (`000`) is retried up to 3 times with the same file and key. A 412 after a retry is accepted only if a `HEAD` shows an ETag equal to the file's md5 (our own earlier put whose 200 was lost); any other 412 or answer fails the run |
| Dump upload (AC-5) | Endpoint and token | `/etc/yzi/r2-dump.conf` (root, mode 600): `endpoint=`, `bucket=yzi-pg-backup`, `key=`, `secret=`, read by `r2.sh`. The key pair reaches curl on stdin, never on its command line (as today) |
| Upload status (AC-12) | Last results | `/var/lib/yzi/pg-dump.status`, two independent lines, each replaced on its own through a temp file and `mv`: `ok <epoch> <key> <bytes>` (only after HTTP 200, or the accepted 412 above) and `fail <epoch> <reason>`. An `ERR` trap set at the top of the step writes the `fail` line for any failure, before `set -e` exits |
| Dump freshness (AC-12) | Warnings | `yzi-health-postgres` reads the status file: a `fail` line newer than the `ok` line warns; an `ok` whose epoch is older than 26 hours, or no `ok` line, warns. At most every 6 hours it sends `HEAD` for the key in the `ok` line with the upload token from `/etc/yzi/r2-dump.conf`; it warns unless the answer is 200 with a `Content-Length` equal to the recorded bytes. Only a good answer is cached; a failure is checked again on the next health run |
| Retention (AC-5) | 14 days protected, 35 days kept | R2 lock rule `dumps` (prefix `dumps/`, 14 days) and lifecycle rule `dumps` (prefix `dumps/`, delete after 35 days), set in the dashboard or with `wrangler r2 bucket lock add` and `wrangler r2 bucket lifecycle add`; written down in the runbook |
| Restore (AC-6) | Which dump | Chosen by the operator from `restore-drill.sh --list`: key, size and R2 upload time (`LastModified`, set by R2, so it cannot be forged). After a break in, only a dump uploaded **before** the break in is trusted: the server holds the public key, so an attacker can upload convincing fake dumps under new names |
| Restore (AC-6) | Keys | A read only R2 token for `yzi-pg-backup` and the `age` private key (the single `AGE-SECRET-KEY-1…` line), typed in at `read -s` prompts from the password manager, written only to a root only folder on tmpfs (`/run/yzi-drill.*`) and deleted at the end |
| Restore (AC-6) | Marker comparison | Live `store_check` rows (when the live database has that table, and the dump has it too) against the restored ones: `created_at` before the key's `<YYYYMMDD>T<HH>Z` hour start must be present, after the object's R2 `LastModified` must be absent, in between is not judged (the dump's snapshot moment lies inside that window) |
| Restore (AC-6) | Roles and extensions | The drill restores with `--no-owner --no-privileges`, so the scratch cluster needs no roles. A real restore runs `ops/postgres/provision.sh` first (roles `yzi_owner` and `yzi_app`, the seven extensions), then `pg_restore --exit-on-error` with owners and grants kept |
| Restore (AC-6) | The list | `restore-drill.sh --list`: `ListObjectsV2` on `dumps/` through `r2.sh` (query in canonical order, `list-type=2&prefix=dumps%2F`, plus `continuation-token` for more than 1,000 keys), parsed with `python3`; shows key, size and `LastModified` |

### Configuration required

- `MARKETPLACE_DATABASE_URL`: runtime connection, socket and no password: `postgresql://yzi_app@localhost/yzi_marketplace?host=/var/run/postgresql`. Not a secret, but listed in `.env.example` by name only.
- `MARKETPLACE_MIGRATE_URL`: the same for `yzi_owner`, used only by `prisma migrate deploy`. Passed inline by the deploy command, not stored in the server `.env`; listed in `.env.example` for local use.
- `MIGRATE_URL` (deploy script only, on your computer): overrides the owner URL the deploy migrates with. Used only by the broken migration drill: `MIGRATE_URL='postgresql://yzimigrate@localhost:5433/drill?host=/var/run/postgresql'`. The port goes in the host part (`localhost:5433`), because Prisma's schema engine ignores a `port=` query parameter and would silently migrate the live database on 5432. The scratch cluster has a `yzimigrate` login role and a database `drill` owned by it, with peer auth (`ops/postgres/RUNBOOK.md`).
- Host only, never in the app `.env` (amended 28 Nov): `/etc/yzi/r2-dump.conf` (root, mode 600) with the R2 endpoint (`<account>.r2.cloudflarestorage.com`, account `28a24ac5…`), `bucket=yzi-pg-backup` and the upload token's key pair; `/etc/yzi/pg-dump.age.pub` (root, mode 644, not secret). A copy without secrets lives at `ops/postgres/r2-dump.conf.example`.
- In R2 (dashboard, or Wrangler signed in to account `28a24ac5…`): the `dumps` lock rule and the `dumps` lifecycle rule on `yzi-pg-backup`; the upload token (Object Read & Write, `yzi-pg-backup` only); the restore token (Object Read only, `yzi-pg-backup` only, password manager only).

### Critical test scenarios

- Happy path: a fresh PGlite database gets every migration, a `StoreCheck` row is written through the repository and read back; verifies **AC-11**, **AC-4**.
- Failure: the PGlite socket is closed mid test; a marketplace route answers 503, `/api/sera/health` answers at once with `down`, a Sera route still answers; the socket reopens and the marketplace route answers again. Then on the server: `systemctl stop postgresql`, the same checks, `systemctl start postgresql`; verifies **AC-9**.
- Permission: on the server, `yzi_app` attempts `DROP TABLE store_check`, `CREATE TABLE x()` and `SELECT * FROM _prisma_migrations`, and all fail; verifies **AC-2**.
- Deploy failure: `MIGRATE_ONLY=1 MIGRATE_URL='postgresql://yzimigrate@localhost:5433/drill?host=/var/run/postgresql'` runs a deliberately broken migration against the scratch cluster; the script exits non zero before any restart step and `yzi_marketplace` gains no migration; verifies **AC-3**.
- Dump upload, offline (`ops/postgres` script tests run by `npm test` with a fake `curl` and `age` on `PATH`, or `bash` tests under `node --test`): the key is built from the UTC date and hour; a 412 from the put marks the run `fail` and never `ok`; a 200 writes `ok <epoch> <key> <bytes>`; the plain dump is still test read; verifies **AC-5**, **AC-12**.
- Dump on R2: after one nightly run the key exists (`--list` shows it); a second put of the same key answers 412; a delete and a replace of it with the server's token are refused while it is under 14 days old; a read of a missing key in `yzi-sera-storage` answers 403 (never a put there: a wrongly scoped token would write into the résumé bucket). The exact status R2 returns for each is recorded in `verify.md` and asserted from then on; verifies **AC-5**, **AC-8**.
- Restore: `restore-drill.sh --dump <key>` with the read only token and private key typed in restores into the scratch cluster; marker rows before the upload time are present, after it absent; verifies **AC-6**, **AC-8**.
- Health: a crafted `fail` line newer than the `ok` line, an `ok` 27 hours old, a missing status file, an `ok` naming a key that is not in R2, and an `ok` whose recorded bytes differ from the object's size each warn; a fresh `ok` with the key present does not; a step that fails inside `pg_dump` or `age` leaves a `fail` line; verifies **AC-12**.
- Lint: a file calling `$queryRawUnsafe` fails `npm run lint`; verifies **AC-13** (and rule 4).

## Build plan

Tracer Bullet: first a thin thread from a test through Prisma to a real Postgres on the server and back out to R2, then thicken. Slice 1 runs locally and unblocks feature 14 at once, but is not called done until its thread has also run once against the real socket on the server (task 5). Slices 2 and 3 are server work. Slice 4 (the vault) was Cloudflare work; slices 3 and 4 are replaced by slice 5 (28 Nov), which starts with one locked, encrypted dump reaching R2 before anything old is removed. Slices 1 and 2 are done; slice 5 is what remains.

**Slice 1: local thread (proves Prisma 7 in this codebase)**
1. Add `prisma`, `@prisma/client`, `@prisma/adapter-pg` and `pg` as dependencies (`prisma` must be a runtime dependency, because the deploy runs `npm ci --omit=dev` and then `migrate deploy`), and `@electric-sql/pglite` and `@electric-sql/pglite-socket` as dev dependencies. Generator `prisma-client`, `moduleFormat = "esm"`, output `server/db/generated`; `db:generate` script plus a `pretest` hook. Prove the generated client loads in plain JavaScript ESM on Node 24 on Windows through Node's type stripping. If it does not, compile the generated folder to JavaScript inside `db:generate` (one `tsc` or `esbuild` call). If neither works cleanly, stop and return to `/architect` (that is the point to switch to `pg` plus SQL). Satisfies **AC-11**.
2. `prisma/schema.prisma` with the table rules above and the `StoreCheck` model; `prisma.config.ts`; first migration; `server/db/client.js` with the lazy getter and dynamic import, the hand built `pg.Pool`, the error allowlist and 503 mapping, and the cached background health check feeding the health `db` field. Satisfies **AC-9**, **AC-10**, **AC-13**.
3. `server/db/testDb.js`: one PGlite per test file with `pg_trgm` and `citext`, served by `pglite-socket` on port 0, every `prisma/migrations/*/migration.sql` applied in order, the Prisma client on a pool of `max: 1`. Add the happy path, PGlite failure and Sera unchanged tests above. Add `npm run db:dev` for local work: a persistent PGlite in `.pglite/` (gitignored), plus a second PGlite with the needed extensions as the shadow database for `migrate dev`. If `migrate dev` cannot run against PGlite, use Docker Desktop with a Postgres 18 image for authoring migrations only; tests stay on PGlite. Satisfies **AC-11**, **AC-9**, **AC-10**.
4. ESLint `no-restricted-properties` for `$queryRawUnsafe` and `$executeRawUnsafe`; Prisma `log: ['warn', 'error']`; database errors logged as code and model only. Satisfies **AC-13**.

**Slice 2: the thread on the server**

5. First confirm on BigRock that the app user (`yzi`), app path (`/home/yzi/yzi-backend`) and Node (`/opt/node`) match `AGENTS.md`. Then `ops/postgres/provision.sh` (idempotent, run as root): PGDG repo; `postgresql-18`, `postgresql-18-pgvector`, `postgresql-18-postgis-3`, `pgbackrest`, `acl`; `ops/postgres/conf.d/yzi.conf`; `pg_hba.conf` and `pg_ident.conf`; OS user `yzimigrate` (not in group `yzi`) with the ACLs listed in *Access*; roles, database, default privileges and all seven extensions. Then run slice 1's `StoreCheck` write and read once over the real unix socket (as `yzi`, with the generated client) before going further. Satisfies **AC-1**, **AC-2**, **AC-13**.
6. `scripts/deploy-yzivps.sh`: run `npm run db:generate` before upload; add `prisma`, `prisma.config.ts` and `server/db` (with `generated/`) to `RUNTIME` and `prisma` to the pre deploy backup tar; add `import("./server/db/client.js")` to the step 3 module load check; after the live interview guard and immediately before the restart, always run the `yzimigrate` command from *Access*, and exit before the restart if it fails; add a `MIGRATE_ONLY=1` mode that stops after migrating (for the failure drill); add both URL names to `.env.example` and `MARKETPLACE_DATABASE_URL` to the server `.env`. Write `ops/postgres/RUNBOOK.md`: a failed migration (fix the SQL or the data, `prisma migrate resolve --rolled-back <name>`, roll the code back from the backup tgz if needed, deploy again; there are no down migrations). Deploy. Satisfies **AC-3**, **AC-10**.
7. On the server, insert marker rows (the `psql` command in *Value sourcing*) and check them after a backend restart, a `postgresql` restart, a reboot (in a quiet window, no live interview) and the next deploy. Run the permission scenario, the stopped Postgres scenario and the broken migration drill. Satisfies **AC-4**, **AC-2**, **AC-9**, **AC-3**.

**Slice 3: backups, restore and watch** (built 27 Nov; replaced by slice 5 on 28 Nov. Task 9, the nightly plain dump, stays; tasks 8, 10 and 11 are retired with pgBackRest)

8. You create the R2 bucket `yzi-pg-backup` and a token scoped to it alone (read, write, delete) in the Cloudflare dashboard, and add the bucket lock rule `wal` (prefix `pgbackrest/archive/yzi/18-`, 14 days; never a lock on `pgbackrest/backup/`), and store the token and a new random cipher passphrase in the password manager. Write `/etc/pgbackrest/pgbackrest.conf`, then do `stanza-create`, `check`, a first full backup **and a first restore into the scratch cluster** before anything else in this slice; if R2 fails here, switch to WAL-G and note it in this spec. Then add systemd timers in `ops/postgres/`: weekly full on Sunday at 20:30 UTC, daily differential at 20:30 UTC (before `yzi-backup` at 21:30). Satisfies **AC-5**, **AC-8**.
9. Add a step to `yzi-backup`: `umask 077; sudo -u postgres pg_dump -Fc yzi_marketplace` into the nightly set, then a `pg_restore --list` test read. Keep the step's source in `ops/postgres/`. Satisfies **AC-7**.
10. `ops/postgres/restore-drill.sh`: a scratch cluster in `/var/tmp` with port 5433, its own `unix_socket_directories`, `archive_mode = off` and `shared_buffers = 128MB`; it reads the R2 token and passphrase from prompts (typed in from the password manager), runs `pgbackrest restore --type=time --target=<second>`, compares the marker rows, then runs `pg_restore` of the latest nightly dump into a scratch database, and tears everything down. Run it in a quiet window and record the evidence in `docs/specs/0005-marketplace-data-store/verify.md`. Satisfies **AC-6**, **AC-7**, **AC-8**.
11. Add checks to `yzi-health` (queries via `sudo -u postgres`): `pg_isready`; the archiver conditions in AC-12; `pg_wal` size; available memory; newest backup age from `pgbackrest info --output=json`. Satisfies **AC-12**.

**Slice 4: the backup vault (amendment of 27 Nov, because R2 has no versioning)** (retired on 28 Nov by slice 5: the Worker was deployed once and is to be deleted; kept here as history)

12. Thin thread first: you create the bucket `yzi-pg-vault` (no token for the server) and a read only token scoped to it (into the password manager). Before writing code, list `yzi-pg-backup` while a differential runs, to confirm the file pgBackRest writes last and the exact key shapes for the allowlist (done 27 Nov: `backup.manifest`, shapes in *Value sourcing*). Write `ops/r2-vault/` (code and offline tests done 27 Nov):
    - `plan.js`: a pure function that takes the listings and returns what to copy, following the rules in *Value sourcing* (allowlist, WAL first, finished folders, last file last, info files after folders, `history/` once a day, caps, never an overwrite or a delete). Its tests are in `plan.test.js`, run by `npm test`.
    - `worker.js`: the scheduled handler. It lists by prefix within the call budget, calls `plan.js`, and copies each object by streaming it from `SRC` to `DST` through a `FixedLengthStream` with a create only put. It stops the WAL part at a failed WAL copy and the backup part at a folder that does not complete, carries on to the info files, and writes `vault-status.json` to `SRC` in a `finally` block. Its run is tested against fake buckets in `worker.test.js`.
    - `wrangler.toml` (Workers Free values, see *Configuration required*).

    Deploy it, and confirm one WAL file reaches the vault before going further. Satisfies **AC-5**.
13. Let it fill: the next differential and the current full reach the vault. Read each run's CPU time and R2 call count in the dashboard against the CPU pass mark in *Configuration required*; if it is missed, lower `MAX_OPS` or take up `repo1-bundle` (Follow-up). With a temporary vault write token, prove the two R2 behaviours the Worker relies on: a create only put of an existing key returns `null` and changes nothing, and an overwrite of a locked key is refused (note whether as `null` or an error). Then add the vault's bucket lock and the 35 day lifecycle rule on the three prefixes only. Cloudflare's bucket lock page says a lock takes precedence over a lifecycle rule and the object is deleted once its lock has ended (read 27 Nov); the day 36 drill (task 14) proves it on the real bucket. Try a put and a delete on `yzi-pg-vault` with the server's token, and expect both refused; plant the junk key `pgbackrest/backup/yzi/junk.txt` and expect it rejected, then delete it. Satisfies **AC-5**.
14. Add `--vault --history <day> --set <label>` to `ops/postgres/restore-drill.sh` (done 27 Nov; the run itself waits for the vault to fill):
    - It builds its config from `pgbackrest.conf.example`, as described in *Value sourcing*.
    - It prompts for the R2 account id, the vault read only token, the passphrase and a temporary vault write token.
    - It copies the `history/<day>/` info files over the root keys through `ops/postgres/r2.sh`.
    - It runs `pgbackrest verify --set=<label>`, then restores the chosen set into the scratch cluster to a chosen second.
    - A `--vault --list` mode (read only token only) lists the `history/` days, the complete sets with their end times, and the vault's `vault-status.json`, so the operator has the inputs the selection rule in *Value sourcing* needs.
    - With no live database (a rebuilt machine), it skips the marker comparison and says so.

    Record the evidence in `verify.md`, and delete the temporary token. The AC-6 drill cluster and the broken migration drill cluster both use port 5433, so never run them at the same time (noted in the runbook). `ops/postgres/RUNBOOK.md` has a *Restore after a break in* section:
    - Work from a clean computer, never the compromised server.
    - Wait until the **vault's own** `vault-status.json` (read with `--vault --list`, never the copy in `yzi-pg-backup`, which the attacker can forge) shows `backlogWal` 0, so the WAL still locked in `yzi-pg-backup` reaches the vault, which keeps the loss to about a minute. Then pause the Worker's cron, so it copies nothing new the attacker writes and cannot put newer info files back at the root, and pause the vault's 35 day lifecycle rule, so it does not age out the backups you need while you work.
    - Choose a set and a `history/` day by the rule in *Value sourcing* (set ended before the break in, under 33 days old; latest history day before the break in and after the set ended).
    - Then restore as in the drill.
    - On day 36 after the first vault fill, run the vault drill again to prove the lifecycle rule did not remove anything needed.

    Satisfies **AC-5**, **AC-8**.
15. Add the vault check to `yzi-health-postgres`: read `vault-status.json` (cached 15 minutes, through `r2.sh` as in *Value sourcing*), and warn when the last success is older than 2 hours, the last run failed, `oldestUncopiedAge` is over 2 hours, or the file is missing or unreadable (done and proven on the server 27 Nov), and when `oldestUnvaultedBackupAge` is over 8 hours. Install it into `yzi-health` with `install-backups.sh` now, before the Worker is deployed: its "missing" warning is the reminder until the first run. Satisfies **AC-12**.
16. Cross check fixes (27 Nov, second review), in `ops/r2-vault/` and `ops/postgres/`:
    - Hijack defences: `ARCHIVE_IDS` (replaces `PG_MAJOR`), the one step WAL folder rule, the timeline `.history` rule, and the future label rule, all as in *Value sourcing*; planned and tested in `plan.js`.
    - `SKIP_LABELS`, `skipped`, `oldestUnvaultedBackupAge`, and the status written to both buckets.
    - The budget: every listing call counted and stopped at the budget, one page of source WAL per run, the source and vault archive roots listed with delimiter `/` (for archive ids and info files), the status writes always reserved; plan once per run; look a key up in the vault listing before the allowlist patterns; the exact `backup.manifest` key in the Worker as in the planner; cancel the source body when a put is refused.
    - `restore-drill.sh`: `--vault --list`, `verify --set`, the marker comparison skipped with no live database.
    - `yzi-health-postgres`: the backup lag warning.
    - Tests: the new planner and Worker scenarios in *Critical test scenarios* (hijack, skip, budget on 20,000 keys, backup age, two status copies).

    Satisfies **AC-5**, **AC-8**, **AC-12**.

**Slice 5: one locked, encrypted dump a day (amendment of 28 Nov, owner's 24 hour target)**

Tracer Bullet again: one real dump reaches R2 under the lock before anything is removed. pgBackRest keeps running beside it until the first restore from a dump has passed (strangler), then it goes.

17. You, in the Cloudflare dashboard (account `28a24ac5…`): create the upload token (Object Read & Write, `yzi-pg-backup` only) and the restore token (Object Read only, `yzi-pg-backup` only, straight into the password manager); add the lock rule `dumps` (prefix `dumps/`, 14 days) and the lifecycle rule `dumps` (prefix `dumps/`, delete after 35 days) on `yzi-pg-backup`. On your computer: `age-keygen -o yzi-pg-dump.key`, put the whole file's text in the password manager, keep the printed public key, then delete the file. Satisfies **AC-5**, **AC-8**.
18. Thin thread: on the server, install `age` (apt) and write `/etc/yzi/pg-dump.age.pub` and `/etc/yzi/r2-dump.conf` (mode 600, the upload token typed in, never pasted into chat or git). Extend `ops/postgres/r2.sh` with an optional extra header (for `If-None-Match: *`), a proper `HEAD` (`curl -I`, since `-X HEAD` waits for a body) and a reader for `r2-dump.conf`. Extend `ops/postgres/yzi-backup-postgres` as in *Value sourcing* (one dump, test read, encrypt that file, the random suffixed key, create only put with retries, the `ERR` trap and the two line status file). Run it once by hand; prove a second put of the same key answers 412, a delete and a replace with the upload token are refused, and a read of a missing key in `yzi-sera-storage` answers 403, and record each exact status in `verify.md`. The old account wide token stays: pgBackRest still uses it until task 21. Satisfies **AC-5**, **AC-7**, **AC-8**.
19. Rewrite `ops/postgres/restore-drill.sh` around dumps: `--list` (R2 `ListObjectsV2` on `dumps/` through `r2.sh`, its query string sent already in canonical order, `list-type=2&prefix=dumps%2F`, because curl 7.81 signs the query as given; prove it on the server) and `--dump <key>`: prompts (`read -s`) for the read only token and the private key, keeps them on tmpfs, downloads, decrypts, restores with `--no-owner --no-privileges --exit-on-error` into the port 5433 scratch cluster, compares the marker rows as in *Value sourcing*, skips the comparison with no live database or no `store_check` in the dump, and cleans up whatever happens. Run it once and record the evidence in `verify.md`. Satisfies **AC-6**, **AC-8**.
20. Replace the archiver, pgBackRest and vault checks in `ops/postgres/yzi-health-postgres` with the dump checks in *Value sourcing*, keep `pg_isready`, and install with `install-backups.sh`. Prove each warning with crafted status files. Satisfies **AC-12**.
21. Retire, once task 19 has passed: in a quiet window, `archive_mode = off` (and drop `archive_timeout` and `archive_command`) in `ops/postgres/conf.d/yzi.conf`, restart Postgres and confirm `SHOW archive_mode` answers `off`; only then delete the old account wide token (`33d18164…`) in the dashboard, and disable and remove the `pgbackrest-full` and `pgbackrest-diff` timers, `/etc/pgbackrest`, the spool and the package; in R2 delete the Worker `yzi-pg-vault` (`wrangler delete`), empty and delete the bucket `yzi-pg-vault`, remove the `wal` lock rule and then everything under `pgbackrest/` in `yzi-pg-backup`. In the repo delete `ops/r2-vault/`, `pgbackrest-setup.sh`, `backup-enable.sh`, `pgbackrest.conf.example`, `systemd/pgbackrest-*`, and the pgBackRest line in `provision.sh`; rewrite the backup sections of `ops/postgres/RUNBOOK.md` (setup; everyday; the monthly drill, which also proves the newest dump decrypts with your key, since a swapped public key on the server would make new dumps useless; a quarterly check that the `dumps` lock rule still exists; a real restore, `provision.sh` first; after a break in: a rebuilt server only, and trust only dumps uploaded before the break in). `npm test`, lint and build stay green. Satisfies **AC-5**, **AC-12**.

## Migration plan

**Strategy**: strangler. The nightly dump (running since 27 Nov, AC-7) gains encryption and the locked upload first; pgBackRest and the vault keep running untouched until a restore from an uploaded dump has passed.
**Phases**:
1. Tasks 17 and 18: tokens, rules and keys; the first locked dump in R2. The old account wide token stays live (pgBackRest uses it) until phase 3.
2. Tasks 19 and 20: the drill restores from a dump; health watches the dumps.
3. Task 21: archiving off and confirmed, then the old token deleted; pgBackRest and the vault removed; code and runbook cleaned up.
**Rollback**: until phase 3 nothing old is touched, so stopping is free. After phase 3, turning continuous archiving back on means running `pgbackrest-setup.sh` and `backup-enable.sh` again from git history (about an hour, plus a Postgres restart).
**Risks**: deleting the old token before `archive_mode` is off would stall archiving and pile WAL up in `pg_wal` (task 21 orders it after the restart); until then that token can still reach every bucket, `yzi-sera-storage` included, so phase 3 should follow within days; the `archive_mode` restart must miss any burst of use (quiet window; marketplace routes answer 503 for a few seconds, Sera is unaffected); objects under the old `wal` lock (including the lock probe, locked until about 11 Dec) cannot be deleted before their lock ends, so a few may linger until then.

## Consequences

**Positive**:
- Features 14 to 38 get constraints, transactions, joins, search, geo and vectors from day one, with no later data migration.
- (Amended 28 Nov) At most a day lost in any failure, including a break in; restore any night of the last 35 days; the last 14 days of R2 copies cannot be erased from the server; the R2 copies cannot be read without your private key; plus the plain nightly dump on the server.
- Tests stay offline and need nothing installed.

**Negative / tradeoffs**:
- A new service to run, patch and watch on a 3.8 GB server that already hosts MariaDB, WordPress, Apache and two Node apps. Memory is the first limit to watch.
- About a day of operations work (slices 2 and 3) landed three days before launch, and slice 5 removes most of it again: the 24 hour target came after the build.
- Prisma adds a generate step to every deploy and a second way to query; search, vector and geo reads are raw SQL inside Prisma anyway.
- Tests run on Postgres 19 (PGlite) while production runs 18, so a migration that uses something new in 19 passes tests and still fails in production; rule 6 and the deploy's migration step (which stops before the restart) are the guard.
- (Amended 28 Nov) Up to 24 hours of marketplace work (applications, profile edits, status changes) can be lost. Hourly dumps cut that to an hour with only a timer change, cheap while the database is small. There is no restore to a chosen second any more. After a break in, an attacker can upload fake dumps (the server holds the public key), so a restore must use a dump uploaded before the break in. A break in still exposes the live database and the plain dumps on the server; only the R2 copies are protected. An attacker could also swap the public key on the server so later dumps become unreadable to you; the monthly drill is what notices. Anyone who can sign in to the Cloudflare account can remove the lock and delete the bucket, so that login needs two factor sign in.
- `yzimigrate`'s deny entries cover only what was in `/home/yzi` when provisioning last ran; rerun it after adding a folder there.
- The backup is only as good as the `age` private key: lose it and every dump in R2 is unreadable (the plain dumps on the server are the only other copy). Keep a second, offline copy of it.
- A dump of a large database is slower and heavier than WAL streaming, and the upload holds the whole file in memory (`--data-binary`, a single PUT): at today's size (8 MB) that is nothing, but revisit at a few hundred MB on this 3.8 GB server (multipart upload, or a streamed tool).
- The deploy gains a migrate step, a second OS user and a runbook; a failed migration needs a person to clear it before the next deploy.
- `prisma` becomes a runtime dependency on the server.

**Neutral**:
- Sera keeps its JSON files; any later link between a Sera report and a profile is a read across the two stores (feature 15 decides how).
- Host configuration moves into the repo under `ops/postgres/`, a new pattern for this project.

## Follow-up

- [x] Feature 14 (data model) designs its tables to the table rules above (spec [0006](../0006-marketplace-data-model/index.md), 29 Nov).
- [ ] Ubuntu 22.04 standard support ends in April 2027: plan the server's OS upgrade. The PGDG packages keep the same Postgres major across it.
- [ ] There is no outbound alert channel yet, so `yzi-health` warnings are only seen when someone looks (hardening features 3 and 4).
- [ ] Feature 5: point `scripts/pull-yzivps-backup.sh` at BigRock and include the nightly `pg_dump`.
- [ ] If marketplace use grows, consider an hourly dump timer (same key format) to cut the worst loss from a day to an hour.
- [ ] The 24 hour target can lapse unseen: `yzi-health` warnings stay on the server. An alert that leaves the server (a mail through the send only Postfix, plus an outside dead man check that notices a missing nightly run) belongs to hardening features 3 and 4.
- [ ] Root `AGENTS.md` and `server/AGENTS.md` need the new stack line, the table rules, `ops/postgres/`, the new `RUNTIME` entries and the two env names (for `/sync`).
- [ ] Revisit the query layer if raw SQL grows past about half of the marketplace queries (the case for `pg` plus SQL).
- [ ] Plan the Postgres 19 upgrade (`pg_upgradecluster`) in 2027, once the extensions support it. PGlite already runs 19, so after it tests and production match and rule 6 relaxes.
- [ ] Confirm the Cloudflare account `28a24ac5…` has two factor sign in (the lock does not survive a stolen Cloudflare login).
- [ ] After 2026-12-11, the lock probe `pgbackrest/archive/yzi/18-lock-probe.txt` and the last locked WAL can be deleted (slice 5, task 21).
- [ ] Root `AGENTS.md` operations needs the nightly locked dump (`dumps/` in `yzi-pg-backup`, the `age` keys, `/etc/yzi/r2-dump.conf`) and the `yzimigrate` ACL note (for `/sync`).
- [ ] Spec 0004 mentions MariaDB grants only; add the new `yzi_marketplace` roles to its verification list.
- [ ] Connect Prisma's local MCP server in your MCP settings, for the local dev database only (it can run `migrate dev`, so never point it at production): `claude mcp add prisma -- npx -y prisma mcp`.
- [ ] Installed skills belong in root `AGENTS.md` `## Agent skills` (Prisma, project wide) and a nested `server/db/AGENTS.md` once it exists (PostGIS, area specific) (for `/sync`). Record the declined ones (`timescale/pg-aiguide`, `supabase/agent-skills`, `crystaldba/postgres-mcp`, `oakoss/agent-skills` pglite) on its `Declined:` line.
- [ ] `prisma-database-setup` now says it is a deprecated alias of `prisma-orm-setup`; consider installing that one (`npx skills add prisma/skills --skill prisma-orm-setup`).
