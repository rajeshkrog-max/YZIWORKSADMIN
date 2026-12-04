# 0005. Rationale: PostgreSQL as the marketplace system of record

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

> ⚠️ Premise note: picking the long term engine now is right, because the data model and its store are the costliest things to redo (basis: data model is the costliest thing to redo, your scope's feature 13). But it adds a new service, backups and a restore drill (about a day of server work) three days before the 30 Nov date. The build plan puts the local thread first so feature 14 can start at once, while the server and backup slices run beside it.

The 23 Nov plan turns YZI Works into a two sided work marketplace across ten engagement types, including hyperlocal work, with matching that "AI may help rank". Records are relational (people, roles, employers, opportunities, tags, applications, assessments, engagements, status history), searched and filtered by many people, edited with permissions, and audited. Today the backend keeps JSON files (`server/store.js`), which suits one Sera session per file but has no queries, constraints, transactions or indexes (basis: your `server/AGENTS.md` file store).

Forces, from your answers on 27 Nov:
- **Never migrate the core data later.** Choose for where the product is going, not only the pilot.
- **Pilot scale** for six months (hundreds of opportunities, a few thousand candidates), and only this backend reads or writes the data.
- **Almost no data loss** if the disk dies, so a nightly backup is not enough; the copy must leave the server continuously.
- **Vectors wanted** for AI matching, plus search and hyperlocal distance.
- **Host**: BigRock VPS, Ubuntu 22.04, 2 vCPU, 3.8 GB memory (2.4 GB free), 71 GB free disk, MariaDB 11.8 already running for WordPress, no Postgres (checked over ssh on 27 Nov). Self hosting with systemd, `yzi-backup` and `yzi-health` is how everything else is run (basis: your `AGENTS.md` operations section).
- **Tests** run with `node --test`, offline, on Windows, before every deploy (basis: `AGENTS.md`, `npm test`).
- **Live Sera** must keep working untouched (basis: `AGENTS.md` rules, scope feature 13 done when).
- **Personal data**: candidate profiles, phones and emails. Keep them out of logs and git; India's DPDP Act applies (basis: your `AGENTS.md` candidate data rule).

## Options considered

Whole store setups, compared as a system (engine, where it runs, backup).

### Option 1: SQLite on the VPS with Litestream to R2

A database file inside the Node process (`node:sqlite` or `better-sqlite3`), streamed to R2 by Litestream.

**Pros**: no new service, no password, offline tests for free, about a second of loss, easiest to run.
**Cons**: one writer process on one machine; a second app, a second server or a worker means migrating to a server database, which is the outcome you ruled out. `node:sqlite` is still a release candidate.

### Option 2: MariaDB already on the server

A new database in the MariaDB 11.8 that WordPress uses, already health checked and dumped nightly.

**Pros**: nothing new to install or watch; backup already in place.
**Cons**: weaker together on full text, geo and vectors (MariaDB vectors are young); tests need a MariaDB on Windows or a fake; near zero loss needs binlog shipping to R2, which is hand built.

### Option 3: PostgreSQL 18 on the VPS, pgBackRest to R2 (chosen)

A new Postgres on the same server, socket only, continuous WAL archive to a private R2 bucket, PGlite for tests.

**Pros**: one engine for records, search (`pg_trgm`, full text), geo (PostGIS), vectors (pgvector) and queues (`SKIP LOCKED`); no network hop; free; data stays on your server in India; moving to a managed host later is a dump and restore of the same engine.
**Cons**: you operate, patch and watch it; memory on a 3.8 GB server; about a day of setup before launch.

### Option 4: Managed PostgreSQL in Mumbai (Supabase or AWS RDS)

The same engine run by a provider, with backups handled for you. Neon has no Mumbai region.

**Pros**: no backups or upgrades to run; point in time recovery available.
**Cons**: monthly cost (about $15 to $25 and up, with Supabase's point in time recovery a paid add on; prices not confirmed); a network hop from the VPS on every query; a new account and credentials to secure; the data leaves your server.

### Choices inside Option 3

| Layer | Picked | Runner up | Why |
|---|---|---|---|
| Postgres version | 18 | 19 | 19 is weeks old; extensions and pgBackRest may lag. 18 has packages for everything on Ubuntu 22.04. |
| Query layer | Prisma 7 (your pick) | `pg` plus plain SQL | See the note below. |
| Vectors | pgvector | Qdrant (later, only at millions of profiles) | Filters and similarity in one query; one backup; consent withdrawal applies at once. |
| Backup tool | pgBackRest | WAL-G | Most complete: verify, time based retention, encryption, differential backups. |
| Retention | 14 days | 30 days | Matches the 14 sets `yzi-backup` keeps. |
| Test database | PGlite with `pglite-socket` and the official `adapter-pg`; only `pg_trgm` and `citext` loaded until a feature needs `vector` or PostGIS | Community `pglite-prisma-adapter` | Only official packages; same adapter as production; lighter, less fragile tests. |
| Access | Two roles, unix socket, no password | One role migrating at start | A bug or injection in the app cannot drop tables. |
| IDs | UUID v7 by Prisma (`uuid(7)`) | bigint identity | Time ordered, safe in URLs, works the same on 18 (production) and 19 (PGlite). |
| R2 | New bucket, own token | Folder in the résumé bucket | A leaked upload key cannot touch backups. |
| Backup protection | WAL bucket lock plus a Worker filled vault bucket (amended 27 Nov) | pgBackRest second repository on Backblaze B2 with versioning and object lock | See *Amendment* below. |
| Database down | Marketplace 503, Sera unaffected | Refuse to start | A database outage must never stop a live interview. |

**On the query layer.** You chose Prisma 7; my recommendation was `pg` with plain SQL. Prisma will work, and the spec is built around it. The hardest queries this marketplace needs (vector similarity, distance, fuzzy search, status history reports) are raw SQL in Prisma as well, Prisma adds a generate step to the deploy, and its lock in is the highest of the options. In exchange you get models, typed results in the editor and Prisma Migrate. Slice 1 of the build plan proves Prisma 7's generated client in this plain JavaScript backend before anything depends on it, and the Follow-up asks you to revisit if raw SQL grows past about half the queries.

## Rationale

The deciding force is "never migrate the core data later". That rules out Option 1, which is excellent for the pilot but has to be replaced the first time a second process needs the data. It also weighs against Option 2, whose geo, search and vector support is weaker together. Between running Postgres yourself and paying for it, your operating model settles it: you already self host every service with systemd, nightly backups and a health timer, and the data stays on your server in India at no extra cost (basis: your `AGENTS.md` operations section). The one thing self hosting usually lacks, continuous off site recovery, is covered by pgBackRest's WAL archive to R2, which meets your "almost no loss" answer (basis: continuous archiving and point in time recovery). Option 4 stays open: a later move is a dump and restore of the same engine, not a migration.

Keeping vectors, search and geo inside Postgres follows "boring technology first" and "the database's built in search first". Matching always needs vectors and business rules (open, consented, available, in range) in one consistent query, and a withdrawn consent must take effect at once, which only one store guarantees (basis: a relational database is the right default; one copy of personal data). Two roles over a unix socket with no password remove a secret and a whole class of damage (basis: least privilege). Running the backend when the database is down protects the paid product that earns money today.

## Amendment (27 Nov 2026): R2 has no versioning

**What changed.** The first AC-5 asked for object versioning on `yzi-pg-backup`, so that a stolen server token could not erase past backups. While building slice 3 the owner found that R2 has no object versioning. R2 bucket locks (rules that refuse overwrite and delete for a set time) work on WAL. A lock on the backup folders broke the next differential, because pgBackRest saves `backup.manifest.copy` again and again during a backup (evidence in [verify.md](verify.md)). So WAL was protected and base backups were not, and WAL alone cannot rebuild the database.

**Options weighed.**
- **Worker filled vault (chosen).** A scheduled Cloudflare Worker copies finished backup folders and new WAL into a second bucket through R2 bindings. It only adds files. *Pros*: the server holds no credential for the vault at all, so the threat is removed rather than slowed down; it stays on Cloudflare, which you already run; it holds no secret; storage at this size is pennies. *Cons*: new code and a hand deployed Worker to keep alive; likely Workers Paid (about $5 a month) because of the free plan's per run limits; it trusts what reaches the main bucket, so it needs a key allowlist and caps (from the cross check); lag (WAL up to 30 minutes, base backups up to 6 hours); the "finished folder" rule must be proven against how pgBackRest really writes; it does not survive a stolen Cloudflare login.
- **pgBackRest second repository on Backblaze B2 with versioning and object lock.** *Pros*: the textbook immutable setup, built into pgBackRest, no lag. *Cons*: a new provider account and bill; the B2 key sits on the server, where it can still write (locked old versions survive, but the data is reachable); the data, though encrypted, leaves India.
- **Accept the gap.** *Pros*: no work. *Cons*: a stolen server token deletes every base backup; the fallback is the nightly dump pulled by hand to your computer (feature 5), so the loss could be a day or more, against your "almost no loss" answer.
- **Lock the backup folders anyway.** Rejected: every backup fails (seen 27 Nov).

**Why the vault.** Your forces were almost no data loss and self hosting on tools you already run. The vault meets the first even after a break in: base backups from the vault plus the WAL still locked in `yzi-pg-backup` restore to about a minute before the attack. It also meets the second, because it adds no provider and no secret (basis: least privilege; backups the production host cannot delete). B2 stays the runner up if the Worker proves unreliable.

**Cross check of the amendment (27 Nov 2026).** A read only review on a second model (Sonnet) found 8 gaps and 8 soundness points, and you chose to apply every recommended fix:
- no time based "finished folder" fallback, and the last file copied last;
- size, not etag, to detect a mismatch, and never an overwrite;
- the lifecycle rule limited to the locked prefixes, so `archive.info` cannot age out;
- restores from a dated `history/` copy with an explicit set and `pgbackrest verify`;
- a drill config built from the example file, not the server's;
- a key allowlist and per run caps against planted files;
- WAL first with its own share of each run;
- a named status schema and how health reads it;
- planning for Workers Paid.

You kept the full vault over its lighter variant, which copied only base backups and relied on the main bucket's locked WAL.

**Also recorded in this amendment.**
- `yzimigrate` reaches the app by ACLs, not group `yzi`, because that group can read `/home/yzi/backups` (old `.env` copies) and other apps' data (found during slice 2).
- PGlite 0.6 runs Postgres 19.0, not 17 as first written, so rule 6 now guards against 19 only features.
- The broken migration drill URL must carry the port in the host part (`localhost:5433`), because Prisma's schema engine ignores `port=`.

## Update (27 Nov 2026, later): Workers Free, a 2 minute cron, and what the vault build found

**What changed.** The amendment planned the vault Worker for Workers Paid (about $5 a month), with a run every 15 minutes copying up to 2,000 objects. While slice 4 was built, you decided to stay on Workers Free for the long term.

**Options weighed.**
- **Workers Free, with a frugal Worker on a short cron (chosen).** Each run is held to 45 R2 calls (Free allows 50 subrequests a run), and the cron runs every 2 minutes so many small runs do the work of a few big ones. *Pros*: costs nothing; same code and same guarantees; moving to Paid later is two settings, not a rewrite. *Cons*: Free's 10 ms of CPU per run can only be measured once deployed; the Worker had to give up some simplicity (see below); the 6 hour pace for a full backup shrinks as the database grows and must be rechecked; about 200,000 R2 write operations a month (inside the free 1 million, shared with pgBackRest).
- **Workers Paid (the amendment's plan).** *Pros*: 10,000 calls and up to 5 minutes of CPU a run, so a run can copy a whole full backup and the cron can stay at 15 minutes. *Cons*: about $5 a month, which you chose not to spend.
- **Free with the original Worker unchanged.** Rejected: a run makes hundreds of R2 calls and would be cut off at 50 before it writes its status file.

**What the frugal Worker gave up, and why it is safe.**
- A copy no longer checks with a `head` first. The create only put (`If-None-Match: *`) refuses an existing key by itself, and the planner already knows what the vault holds from its listings. This takes a copy from 3 calls to 2.
- Backup folders now complete strictly oldest first. That lets a run check only the newest folder instead of every folder (about 16 checks for 14 days of backups). The cost is that one broken folder holds back the newer ones until a person fixes it; `yzi-health` warns about it, and WAL keeps flowing meanwhile.
- The vault's root info files are read from listings the run already makes, not with four separate checks.

**What the build found (27 Nov, evidence in [verify.md](verify.md)).**
- pgBackRest writes `backup.manifest` last: during a running differential only `backup.manifest.copy` existed. The spec had expected this; it is now confirmed.
- The real key shapes (`.backup` files are `<24 hex>.<8 hex>.backup` and uncompressed), plus two things the allowlist must skip quietly: pgBackRest's own `backup.history/` folder, and the lock test probe, which stays locked until about 11 Dec.
- Starting the WAL listing at the newest key already in the vault could leave a gap forever: a WAL file that reaches the source a little out of order, or a copy that fails while later ones succeed. So the listing starts two WAL folders back, and a failed WAL copy stops the WAL part of that run.
- Ubuntu 22.04's curl 7.81 does not send the `x-amz-content-sha256` header that R2 requires, so the health check and the vault drill share a small curl helper (`ops/postgres/r2.sh`) that sets it and keeps the keys out of the process list.
- The spec's example junk key sits under the `wal` lock, so planting it in the real bucket would fail every vault run for 14 days. The live check uses an unlocked key at the backup root instead; the planner test covers the locked shape offline.
- Cloudflare's bucket lock page says a lock takes precedence over a lifecycle rule, and the object goes once its lock ends. The day 36 drill proves it on the real bucket.

**Why Free still meets AC-5.** The offline Worker test holds every run to 45 real R2 calls and moves a 1,279 file full backup in about 110 runs, 3.7 hours at one run every 2 minutes, inside the 6 hours. WAL gets at least half of every run, far more than Postgres produces. The open risk is CPU, which only the dashboard can show (basis: Cloudflare's Workers limits page, read 27 Nov; your choice to stay on Free).

**Cross check of this update (27 Nov 2026).** A read only review on a second model (Sonnet) read the spec and the vault code and found 12 gaps. One was wrong (it said the Sunday full and differential timers collide; the differential runs Monday to Saturday only). You chose to apply every recommended fix for the other 11:
- Planted keys could steer the Worker: a key under a fake archive id, a fake high WAL folder, or a future dated backup label would freeze the WAL window or pose as the newest complete folder, while health stayed green, because the server's token can still create keys under a lock. Fix: an archive id list, a one step limit on WAL folders, a `.history` file required for timelines above 1, and no future labels. Each rejection fails the run.
- Nothing warned when base backups stopped reaching the vault. Fix: `oldestUnvaultedBackupAge`, warned over 8 hours.
- A broken folder had no way out (its vault copy stays locked 14 days). Fix: `SKIP_LABELS`, plus pausing the lifecycle rule after a break in.
- The 45 call budget could overflow on a first run or after an outage, and the status write was not reserved. Fix: one page of source WAL per run, every listing counted, the status writes reserved; AC-5 now says "status write included".
- The CPU check had no pass mark. Fix: no "exceeded CPU" outcome and a median under 5 ms over 48 hours that include a full backup drain; plan once a run.
- The restore inputs (which history day, which set) had no source, and the status file a restore relies on could be forged. Fix: `--vault --list`, a selection rule, and a second status copy inside the vault.
- AC-8 said the vault token never touches the server, but the drill holds it in a scratch file it deletes. Fix: AC-8 reworded to match; `verify --set`; the marker check skipped on a rebuilt machine.
- Sets near the 35 day line can be missing files. Fix: use sets under 33 days old.
- The two R2 behaviours the Worker relies on (create only put, locked overwrite) were proven only against fakes. Fix: a live check in task 13.
- The health check waited for the Worker. Fix: install it now; "missing" is the reminder.
- Wording: an unfinished folder never blocks newer ones; the Worker uses the exact manifest key. And a follow up to weigh `repo1-bundle`, which would cut a full backup from about 1,279 objects to a handful.

These fixes cost a few calls a run (the second status write, the source archive root listing), so the full backup pace moves from about 3.7 to about 4 hours, still inside the 6 hours. `worker.test.js` proves the real number once the code changes land (build plan task 16).

## Amendment (28 Nov 2026): a 24 hour target, one locked dump a day

### What changed the picture

Task 16 was built and the Worker deployed on 28 Nov (evidence in `verify.md`). Deploying it surfaced three facts:

- **The server's R2 token reaches every bucket.** With it, a put and a delete on `yzi-pg-vault` succeeded (200, 204), so the "server holds no token for the vault" premise of AC-5 never held. Editing the token's bucket scope in the dashboard did not change that. The same token can most likely read `yzi-sera-storage` (candidate résumés) too.
- **The Worker does not fit Workers Free.** Its first run used 35 ms of CPU against the 10 ms a Free cron run allows (it still finished `ok`, but the pass mark was a median under 5 ms).
- **The AC-12 "archive stale" check misfires on an idle Postgres 18.** After a WAL switch with no writes since, the current position is exactly the start of the next segment (`0/29000000`, offset 0). Postgres 18's `pg_walfile_name()` names that next segment, so "current file differs from last archived" is true with nothing waiting. With a quiet pilot database this fired for 19 hours straight. A correct check would compare positions (the end of the last archived segment against `pg_current_wal_lsn()`), not file names.

The owner then chose (28 Nov) a 24 hour target for every failure, a break in included, and to keep the main features first.

### Options considered (for the backup part only)

- **Keep pgBackRest (about a minute of loss) and run the vault copy on the server, hourly.** The same planner and tests, run by a systemd timer through R2's S3 interface into the locked `yzi-pg-vault`; the Worker retired. Pro: restore to any second, and normal failures still lose about a minute. Con: keeps every moving part (WAL archive, async spool, two buckets, the hijack rules, the planner, a second token, the archive health checks) for a guarantee the owner no longer needs.
- **Keep the Worker, relaxed to 24 hours.** Pro: no server token for the vault at all (once the token is scoped). Con: still has to fit Free's 10 ms CPU (35 ms observed), or move to Workers Paid; still all of pgBackRest underneath.
- **No vault.** pgBackRest plus the `wal` lock only. Pro: least work. Con: a stolen server can erase every base backup, and WAL alone cannot rebuild the database.
- **One encrypted dump a day into a locked R2 folder, pgBackRest and the vault retired (chosen).** Pro: the whole backup is one shell step inside the existing nightly run; a finished dump never changes, so its folder can be locked outright, which is exactly what pgBackRest's folder could not be (it rewrites and deletes its files); the server needs only an Object token for one bucket and a public key, so a break in can neither erase the last 14 days nor read any backup; nothing on Cloudflare to deploy. Con: up to a day of marketplace work lost in any failure, no restore to a chosen second, and a dump grows heavier than WAL streaming as the database grows.

### Why the chosen option

The 24 hour target is the deciding force. Once a day of loss is acceptable for every failure, continuous archiving buys nothing the owner asked for, and every piece of the vault existed only to protect pgBackRest's unlockable folders. A daily dump removes the reason for the vault instead of building around it. It is also the boring choice: `pg_dump`, `age`, curl and an R2 lock, each simple to operate at 2 am, and the plain dump already ran every night since 27 Nov (AC-7). (basis: the owner's 24 hour target; your AGENTS.md rule to keep cost and moving parts low; immutable backups via object lock)

Encryption is `age` to a public key rather than a passphrase stored on the server, so the server can write backups it can never read back (runner up: `openssl` or `gpg` with a passphrase file, simpler but readable by anyone who takes the server). (basis: public key encryption for write only backups)

The dump runs inside `yzi-backup` at 21:30 UTC rather than on its own timer, so one run, one status and one warning path cover the whole nightly set. Its key carries the UTC hour so an hourly timer later needs no other change.

What stays from the earlier design: the bucket `yzi-pg-backup`, `r2.sh` (curl with SigV4 and the explicit payload hash), the restore drill's scratch cluster on port 5433, the marker rows, the 14 day lock and 35 day lifecycle numbers, and the rule that restore keys are typed in, never stored on the server. What goes: pgBackRest, `archive_mode`, the `wal` lock rule, the vault bucket and Worker, `ops/r2-vault/` with its planner and 39 tests, and the archiver health checks (and with them the AC-12 misfire).

## Landscape check (27 Nov 2026)

From a web check on 27 Nov 2026. Exact versions are hints; the build confirms them.

- PostgreSQL: 18 is the established stable major; 19 is newly released, and GA packages for every Ubuntu release were not confirmed.
- pgBackRest 2.60.1 (16 Nov 2026) supports S3 compatible stores; R2 is not named in its docs, so slice 3 proves it with a real restore. WAL-G 3.0.10 is similar.
- `pg` 8.23.1 is current; `postgres` (postgres.js) 4.1.1.
- Drizzle ORM v1 is a release candidate (rc.6, 20 Nov 2026). Prisma 7 (Nov 2025) removed the Rust engine and requires driver adapters. Kysely is 0.29.x.
- PGlite ships pgvector and PostGIS as extensions (PostGIS about 19 MB). The installed PGlite 0.6.0 reports `server_version` 19.0 (checked locally on 27 Nov).
- R2 has no object versioning; bucket lock rules by prefix exist (checked by the owner in the dashboard and by a probe on 27 Nov).
- `node:sqlite` is a release candidate (from Node 25.7). Litestream is at 0.5.x.
- Managed Postgres in Mumbai: Supabase and AWS RDS yes, Neon no; prices with point in time recovery were not confirmed.

## Cross check (27 Nov 2026)

A read only review on a second model (Sonnet) found 14 decision gaps and 12 soundness points. You chose to apply every recommended fix; the main ones were a health check that never waits on the database, asynchronous archiving, a scratch cluster that cannot push into the live backup, the `yzimigrate` mechanics, the failed migration runbook, the error allowlist, and AC-13 scoped to what Postgres can promise. You kept the separate `yzimigrate` user (over letting `yzi` map to both roles) and took the lighter test extension set.

## Agent Skills and MCP servers found (27 Nov 2026)

Full list in `docs/.agent-cache/tool-discovery/marketplace-data-store.md`. Official: `prisma/skills` (`prisma-cli`, `prisma-client-api`, `prisma-upgrade-v7`, `prisma-driver-adapter-implementation`, `prisma-database-setup`), `postgis/postgis` (`postgis`), Prisma's local MCP server (`npx -y prisma mcp`). Vendor: `supabase/agent-skills` (`supabase-postgres-best-practices`), `timescale/pg-aiguide` (`design-postgres-tables`, `pgvector-semantic-search`, `design-postgis-tables`). Community: `crystaldba/postgres-mcp` (use `--access-mode=restricted`), `oakoss/agent-skills` (`pglite`, not reviewed). Nothing credible for pgBackRest.

## References

**Project sources**
- `AGENTS.md` (stack, rules, operations, candidate data rule), `server/AGENTS.md` (file store, `RUNTIME` list, deploy), `server/store.js`.
- `docs/scope/marketplace.md` feature 13 and its done when; `docs/scope/index.md` build approach (Tracer Bullet) and GA workflow.
- Spec 0004 (BigRock verification, MariaDB grants, backup timers).
- Your answers on 27 Nov 2026, and the BigRock host check over ssh on 27 Nov 2026.

**Practices and standards**
- The data model is the costliest thing to redo; a relational database is the right default; boring technology first.
- The database's built in search first, a dedicated engine only when measured need forces it.
- Continuous archiving and point in time recovery; test restores, not just backups; keep the encryption key off the server.
- Least privilege for database roles; no secrets where none are needed.
- Backups the production host cannot delete (an off host copy outside the server's credentials).
- Expand, then contract migrations.
- Keep personal data out of logs.

**Links** (web verified on 27 Nov 2026)
- [PostgreSQL versioning policy](https://www.postgresql.org/support/versioning/): supported majors and end of life dates.
- [pgBackRest](https://pgbackrest.org/): current release, S3 compatible repositories.
- [WAL-G releases](https://github.com/wal-g/wal-g/releases/latest): the runner up backup tool.
- [pg on npm](https://registry.npmjs.org/pg/latest) and [postgres on npm](https://registry.npmjs.org/postgres/latest): driver versions.
- [Drizzle ORM latest releases](https://orm.drizzle.team/docs/latest-releases): v1 still a release candidate.
- [PGlite extensions](https://pglite.dev/extensions/): pgvector and PostGIS for tests.
- [Node.js `node:sqlite`](https://nodejs.org/api/sqlite.html): release candidate status (Option 1).
- [Litestream](https://litestream.io/): Option 1's continuous backup.
- Not verified, cited by name only: the Prisma ORM 7 announcement and changelog (19 Nov 2025), the Supabase regions page, Neon's region list, the AWS RDS pricing page.
