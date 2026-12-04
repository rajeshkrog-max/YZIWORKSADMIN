# Marketplace database runbook (PostgreSQL 18 on BigRock)

Spec: [docs/specs/0005-marketplace-data-store](../../docs/specs/0005-marketplace-data-store/index.md). Checks: its `verify.md`.
All commands run on the server (`ssh YZINEW`) as root unless shown otherwise.

## What is where

| Thing | Where |
|---|---|
| Cluster | PostgreSQL 18 `main`, data in `/var/lib/postgresql/18/main`, socket in `/var/run/postgresql`, no TCP port |
| Settings | `/etc/postgresql/18/main/conf.d/yzi.conf` (source: `ops/postgres/conf.d/yzi.conf`) |
| Access | `pg_hba.conf`, `pg_ident.conf` beside it (sources in `ops/postgres/`; originals kept as `*.orig`) |
| Database | `yzi_marketplace`, owned by role `yzi_owner` |
| Roles | `yzi_owner` (schema owner, migrations only, OS user `yzimigrate`), `yzi_app` (reads and writes rows, OS user `yzi`, the backend) |
| Backend URL | `MARKETPLACE_DATABASE_URL` in `/home/yzi/yzi-backend/.env` |
| Logs | `/var/log/postgresql/postgresql-18-main.log` (root and postgres only) |

`yzimigrate` has no shell and no home. It reaches the app folder through ACLs (`getfacl /home/yzi /home/yzi/yzi-backend`): pass through `/home/yzi`, read the app. It is not in group `yzi`, so it cannot read `.env`, `server/data`, `/home/yzi/backups` or the other apps.

## Everyday

```bash
systemctl status postgresql                    # running?
sudo -u postgres psql -d yzi_marketplace       # superuser shell (careful)
sudo -u yzi psql "postgresql://yzi_app@localhost/yzi_marketplace?host=/var/run/postgresql"   # as the app
curl -s localhost:4005/health                  # "db":"up" | "down" | "off"
```

Change a setting: edit `ops/postgres/conf.d/yzi.conf` in the repo, copy `ops/postgres` up and run `provision.sh` again. It reloads, and restarts Postgres only when a setting needs it. The backend never needs a restart for a Postgres restart: marketplace routes answer 503 for those seconds, then work again.

```bash
tar -C ops/postgres -cf - . | ssh YZINEW 'mkdir -p /root/yzi-postgres && tar -C /root/yzi-postgres --no-same-owner -xf - && bash /root/yzi-postgres/provision.sh'
```

## Marker rows (durability checks)

```bash
sudo -u yzi psql "postgresql://yzi_app@localhost/yzi_marketplace?host=/var/run/postgresql" \
  -c "INSERT INTO store_check (id, note) VALUES (gen_random_uuid(), 'before <event> $(date -u +%FT%TZ)')"
sudo -u yzi psql "postgresql://yzi_app@localhost/yzi_marketplace?host=/var/run/postgresql" \
  -c "SELECT id, note, created_at FROM store_check ORDER BY created_at"
```

## Migrations

Every deploy (`bash scripts/deploy-yzivps.sh`) runs `prisma migrate deploy` as `yzimigrate`, after the live interview guard and just before the restart. Already applied migrations are skipped, so a second run does nothing. There are no down migrations. Migrations only ever add (expand, then contract in a later migration), because they run while the old code is still serving.

### A migration failed during a deploy

What you see: `MIGRATION FAILED. Nothing was restarted`. The backend still runs the old code and keeps serving. The new files are already uploaded beside it, which is safe because the old code works with the old schema and a crash restart onto the new files only lacks the new tables. Marketplace routes that need the new tables answer errors until this is fixed.

1. Read the error in the deploy output. Then look at what Prisma recorded:
   ```bash
   cd /home/yzi/yzi-backend && sudo -u yzimigrate env HOME=/tmp CHECKPOINT_DISABLE=1 PATH=/opt/node/bin:/usr/bin:/bin \
     MARKETPLACE_MIGRATE_URL='postgresql://yzi_owner@localhost/yzi_marketplace?host=/var/run/postgresql' \
     node_modules/.bin/prisma migrate status
   ```
2. Postgres runs each migration file in one transaction only if the SQL is transactional. Check whether it left part of its changes behind (`\d` in the superuser shell). Undo any part that was applied by hand, as `postgres`.
3. Tell Prisma the failed migration is rolled back, so the next deploy runs it again:
   ```bash
   cd /home/yzi/yzi-backend && sudo -u yzimigrate env HOME=/tmp CHECKPOINT_DISABLE=1 PATH=/opt/node/bin:/usr/bin:/bin \
     MARKETPLACE_MIGRATE_URL='postgresql://yzi_owner@localhost/yzi_marketplace?host=/var/run/postgresql' \
     node_modules/.bin/prisma migrate resolve --rolled-back <migration_folder_name>
   ```
4. Fix the cause on your computer: the SQL (if the migration was never applied anywhere, you may edit it; otherwise add a new migration) or the data that broke it. Run `npm test`.
5. Deploy again. If you need the old code back instead, restore it from the backup the deploy made (`/home/yzi/backups/yzi-backend-<stamp>.tgz`, as `yzi`), and still do step 3 before the next deploy.

If the change was in fact applied in full by hand, use `--applied <name>` in step 3 instead.

### The broken migration drill (AC-3)

Proves a failing migration stops the deploy before the restart, without touching `yzi_marketplace`:

1. Make a scratch cluster on port 5433 with its own database owned by `yzimigrate`:
   ```bash
   pg_createcluster 18 drill --port 5433 -- --auth-local=peer
   echo "listen_addresses = ''" >> /etc/postgresql/18/drill/postgresql.conf
   pg_ctlcluster 18 drill start
   sudo -u postgres psql -p 5433 -c "CREATE ROLE yzimigrate LOGIN" -c "CREATE DATABASE drill OWNER yzimigrate"
   ```
2. On your computer, add a migration that passes locally and fails on the server, for example `prisma/migrations/29990101000000_drill_fail/migration.sql` with
   `DO $$ BEGIN IF current_user <> 'postgres' THEN RAISE EXCEPTION 'deliberate drill failure'; END IF; END $$;`
3. `MIGRATE_ONLY=1 MIGRATE_URL='postgresql://yzimigrate@localhost:5433/drill?host=/var/run/postgresql' bash scripts/deploy-yzivps.sh` (the port goes in the URL itself: Prisma's schema engine ignores a `port=` parameter) must end with `MIGRATION FAILED` and a non zero exit, and `curl -s localhost:4005/health` on the server still shows the old build.
4. Delete the drill migration on your computer, then `pg_dropcluster 18 drill --stop`. The next deploy replaces `prisma/` on the server whole, so the drill file does not linger.

## Postgres is down

The backend keeps serving Sera and the forms; `/health` shows `"db":"down"`; marketplace routes answer `503 marketplace_unavailable`. `yzi-health` never restarts the backend for it.

```bash
systemctl status postgresql; journalctl -u postgresql@18-main -n 50 --no-pager
tail -n 50 /var/log/postgresql/postgresql-18-main.log
df -h /var/lib/postgresql; du -sh /var/lib/postgresql/18/main/pg_wal
systemctl start postgresql
```

Marketplace routes work again within one health interval (5 s), with no backend restart.

## Locked daily dump (spec 0005 slice 5, replaces pgBackRest and the vault)

Once a night, inside `yzi-backup` (21:30 UTC), `yzi-backup-postgres` dumps `yzi_marketplace`, test reads it, encrypts that same file with `age` to your public key, and uploads it create only to `yzi-pg-backup` as `dumps/yzi_marketplace-<YYYYMMDD>T<HH>Z-<8 hex>.dump.age`. The lock rule keeps every dump for 14 days against the server's own token; the lifecycle rule deletes it after 35. The server holds only the public key, so it can read none of them. The plain dump also stays in the nightly set on this disk. At most a day of marketplace data is lost.

| Thing | Where |
|---|---|
| Public key | `/etc/yzi/pg-dump.age.pub` (root, 644; not secret) |
| Upload config | `/etc/yzi/r2-dump.conf` (root, 600; endpoint, bucket, upload token; example `ops/postgres/r2-dump.conf.example`) |
| Last results | `/var/lib/yzi/pg-dump.status`: an `ok <epoch> <key> <bytes>` line and a `fail <epoch> <reason>` line, each replaced on its own |
| Private key, restore token | your password manager only (keep a second, offline copy of the private key: lose it and every dump in R2 is unreadable) |

`pgBackRest` keeps running beside it until a restore from an uploaded dump has passed (task 19), then task 21 retires it. Until then the sections below about pgBackRest and the vault still describe what runs.

### Setting it up (once)

1. **You, in the Cloudflare dashboard** (account `28a24ac5…`, R2):
   - Create the **upload token**: Object Read & Write, bucket `yzi-pg-backup` only. Keep its key id and secret open for step 3 (never paste them into chat).
   - Create the **restore token**: Object Read only, bucket `yzi-pg-backup` only. Straight into the password manager.
   - **If the dashboard will not let you limit a token to one bucket** (seen 28 Nov), make both through the API instead: create a short lived *bootstrap* token (Manage Account, Account API Tokens, Create Token, Custom token, permission Account / Account API Tokens / Edit, TTL ending today), then run `bash ops/postgres/r2-bucket-tokens.sh` on your computer. It creates `yzi-pg-backup upload (server)` (Workers R2 Storage Bucket Item Write) and `yzi-pg-backup restore (owner)` (Bucket Item Read), each on `yzi-pg-backup` only, tests that each answers 404 there and 403 on `yzi-sera-storage`, and prints the two S3 key pairs once (access key id = token id, secret = SHA-256 of the token value). Delete the bootstrap token afterwards. Never use an Admin token on the server: it could remove the lock.
   - On `yzi-pg-backup`, add the bucket lock rule `dumps` (prefix `dumps/`, 14 days) and the lifecycle rule `dumps` (prefix `dumps/`, delete after 35 days).
2. **You, on your computer**: `age-keygen -o yzi-pg-dump.key`. Put the whole file's text in the password manager (and a second offline copy), keep the printed `Public key: age1…` line, then delete the file.
3. Copy the scripts up and write the server's half (hidden prompts, your own terminal):

   ```bash
   # from Git Bash, never PowerShell 5.1 (its pipe corrupts the tar stream)
   tar -C ops/postgres -cf - . | ssh YZINEW 'mkdir -p /root/yzi-postgres && tar -C /root/yzi-postgres --no-same-owner -xf -'
   ssh -t YZINEW 'bash /root/yzi-postgres/dump-setup.sh'
   ssh YZINEW 'bash /root/yzi-postgres/install-backups.sh'
   ```

4. One dump by hand, then the R2 proofs (token scope, the lock on a probe object, the dump really there). Paste both outputs into `verify.md`. Under the lock R2 refuses a second upload of an existing key with 409 `ObjectLockedByBucketPolicy`, not 412 (seen 28 Nov). Manual dumps go to `/var/backups/yzi-manual/`, outside the nightly rotation:

   ```bash
   ssh YZINEW 'S=/var/backups/yzi-manual/$(date -u +%Y%m%d-%H%M); install -d -m 700 /var/backups/yzi-manual $S && /usr/local/sbin/yzi-backup-postgres $S; cat /var/lib/yzi/pg-dump.status'
   ssh YZINEW 'bash /root/yzi-postgres/dump-probe.sh'
   ```

5. The first restore from that dump (next section). Only when it passes does task 21 retire pgBackRest.

### Everyday

```bash
cat /var/lib/yzi/pg-dump.status                 # last ok and last fail
yzi-health-postgres                             # prints nothing when all is well
ls -l /var/backups/yzi/*/yzi_marketplace.dump   # the plain nightly copies on this disk
```

`yzi-health` warns (never restarts) when Postgres is down (`pg-down`), the last upload failed (`pg-dump-fail`), no dump ever reached R2 (`pg-dump-none`), the newest is older than 26 hours (`pg-dump-stale`), or the newest is not in R2 with its recorded size (`pg-dump-missing`, a `HEAD` at most every 6 hours; `pg-dump-check` when it cannot ask).

### Dump restore drill (monthly, and after any change to backups)

In a quiet window, in your own terminal, with the password manager open:

```bash
ssh -t YZINEW 'bash /root/yzi-postgres/restore-drill.sh --list'
ssh -t YZINEW 'bash /root/yzi-postgres/restore-drill.sh --dump dumps/yzi_marketplace-<YYYYMMDD>T<HH>Z-<8 hex>.dump.age'
```

It asks for the read only restore token and the `age` private key (kept only on tmpfs, deleted at the end), downloads, decrypts, restores into a scratch cluster (port 5433), compares the marker rows (see *Marker rows*: write one shortly before and one after a nightly run to make the comparison mean something) and prints evidence for `verify.md`. It also says whether your private key matches the server's public key: a swapped public key on the server would make new dumps useless to you, and this is what notices. Never run it at the same time as the broken migration drill (same port).

After a break in: run it only on a freshly rebuilt server (`provision.sh` first), and trust only a dump uploaded **before** the break in (the server holds the public key, so an attacker can upload convincing fakes under new names). For a real restore, `pg_restore --exit-on-error` the decrypted dump into a fresh `yzi_marketplace` after `provision.sh`, keeping owners and grants (no `--no-owner`).

### Retire pgBackRest and the vault (spec 0005 task 21, deferred by the owner on 28 Nov)

The first restore from a dump passed on 28 Nov, so this may run any time. Until it does, the old account wide token ("R2 Account Token", key id `33d18164…`) can still reach every bucket, `yzi-sera-storage` included. Run in **Git Bash** (PowerShell 5.1 garbles the quotes), in order; stop if a line does not print what it should. Marketplace routes answer 503 for a few seconds during step 1; Sera is unaffected.

```bash
# 1. Archiving off (must print: off)
ssh YZINEW "sed -i -e 's/^archive_mode = on/archive_mode = off/' -e '/^archive_timeout/d' -e '/^archive_command/d' /etc/postgresql/18/main/conf.d/yzi.conf && systemctl restart postgresql@18-main && sudo -u postgres psql -X -tA -c 'SHOW archive_mode'"
# 2. pgBackRest off the server (must end with: 0)
ssh YZINEW "systemctl disable --now pgbackrest-full.timer pgbackrest-diff.timer; rm -f /etc/systemd/system/pgbackrest-*; systemctl daemon-reload; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get purge -y -q pgbackrest; rm -rf /etc/pgbackrest /var/spool/pgbackrest /var/log/pgbackrest; systemctl list-timers --no-pager | grep -c pgbackrest"
```

3. Only after step 1 printed `off`: dashboard, R2, API Tokens, "R2 Account Token" (All buckets), ⋯, Delete.

```bash
# 4. The vault Worker
cd ops/r2-vault && npx wrangler delete yzi-pg-vault && cd ../..
```

5. Dashboard, R2, `yzi-pg-vault`, Settings, Danger Zone, Empty; then `npx wrangler r2 bucket delete yzi-pg-vault`.

```bash
# 6. Only the old wal lock rule (the dumps rule must stay)
npx wrangler r2 bucket lock remove yzi-pg-backup --name wal
npx wrangler r2 bucket lock list yzi-pg-backup     # must still show "dumps"
```

7. Dashboard, R2, `yzi-pg-backup`, Objects: delete the `pgbackrest/` folder and `vault-status.json`. **Never `dumps/`.** Objects that refuse can go after 2026-12-11.
8. Then `/develop marketplace data store` for the repo side: `archive_mode = off` in `conf.d/yzi.conf` (or the next `provision.sh` turns archiving back on), delete `ops/r2-vault/`, `pgbackrest-setup.sh`, `backup-enable.sh`, `pgbackrest.conf.example`, `systemd/pgbackrest-*`, the pgBackRest line in `provision.sh` and the timers in `install-backups.sh` (or rerunning it re-enables them), and rewrite the backup sections below.

## Backups (pgBackRest, until task 21)

Three layers, all set up by the scripts in `ops/postgres/`:

| Layer | What | When | Where |
|---|---|---|---|
| Continuous | Every WAL file (Postgres's change log), within about a minute | always (`archive_timeout = 60`) | R2 bucket `yzi-pg-backup`, encrypted |
| Base backups | pgBackRest full (Sunday) and differential (other days) | 20:30 UTC, `pgbackrest-full.timer`, `pgbackrest-diff.timer` | same bucket, 14 days kept |
| Nightly dump | `pg_dump -Fc` as `yzi_marketplace.dump` in the `yzi-backup` set | 21:30 UTC | `/var/backups/yzi/<stamp>/` on this disk |

Together they let you restore to any second in the last 14 days. The secrets (R2 access key id and secret, backup passphrase) are in `/etc/pgbackrest/pgbackrest.conf` (root:postgres, 640) and in the owner's password manager. **Lose the passphrase and every R2 backup is unreadable.**

The bucket has one R2 bucket lock rule (R2 has no object versioning): `wal`, prefix `pgbackrest/archive/yzi/18-`, 14 days. Nobody holding the server's token can overwrite or delete recent WAL. **Never lock the backup folders** (`pgbackrest/backup/...`): pgBackRest saves `backup.manifest.copy` again and again during a backup, a lock refuses that, and every backup fails (seen 2026-11-27). `archive.info` and `backup.info` sit outside the rule because pgBackRest rewrites them. The probe file `pgbackrest/archive/yzi/18-lock-probe.txt` from the lock test may be deleted after 2026-12-11.

### Setting it up (once)

1. The owner creates the bucket `yzi-pg-backup` and a token scoped to it in the Cloudflare dashboard.
2. The owner runs, in their own terminal: `ssh -t YZINEW 'bash /root/yzi-postgres/pgbackrest-setup.sh'` (prompts for the key, secret and passphrase).
3. `ssh YZINEW 'bash /root/yzi-postgres/backup-enable.sh'` (stanza, archiving on, check, first full backup).
4. `ssh YZINEW 'bash /root/yzi-postgres/restore-drill.sh --latest --server-conf'` (first restore proof).
5. `ssh YZINEW 'bash /root/yzi-postgres/install-backups.sh'` (timers, nightly dump, health checks).
6. The owner adds the `wal` bucket lock rule (backup folders stay unlocked, see above).

### Everyday

```bash
sudo -u postgres pgbackrest --stanza=yzi info              # backups and the WAL range in R2
sudo -u postgres pgbackrest --stanza=yzi check             # archiving works end to end
sudo -u postgres psql -c "SELECT * FROM pg_stat_archiver"  # last archived, last failure
systemctl list-timers 'pgbackrest-*'
ls /var/spool/pgbackrest/archive/yzi/out | wc -l           # WAL waiting to go to R2 (0 or a few is normal)
```

`yzi-health` warns (never restarts) when Postgres is down, archiving fails, writes wait unarchived for 15 minutes, `pg_wal` passes 2 GB, or the newest backup is older than 36 hours.

### Restore drill (do it monthly, and after any change to backups)

**Retired on 28 Nov:** `restore-drill.sh` now restores from the locked dumps only (*Dump restore drill* above). The pgBackRest version below lives in git history (before slice 5) if you ever need a point in time restore while pgBackRest still runs.

In a quiet window, in your own terminal, with the password manager open:

```bash
ssh -t YZINEW "bash /root/yzi-postgres/restore-drill.sh --target '<YYYY-MM-DD HH:MM:SS+00>'"
```

Pick a second between two marker rows (see *Marker rows*). After the three hidden prompts the output also goes to `/root/yzi-restore-drill-<time>.log`, so closing the terminal does not stop it. It restores into a scratch cluster (port 5433, archiving off), checks the markers, test restores the newest nightly dump, deletes everything, and prints evidence lines for `verify.md`.

### A real restore (the database is lost or damaged)

Stop and think first: a restore replaces the live database. Steps, as root:

1. `systemctl stop yzi-backend` is not needed (Sera does not use Postgres), but marketplace routes answer 503 during the restore.
2. Run the drill to the target second first and check the data there.
3. `pg_ctlcluster 18 main stop`, move `/var/lib/postgresql/18/main` aside (never delete it), then
   `sudo -u postgres pgbackrest --stanza=yzi --type=time --target='<second>' --target-action=promote restore`
4. `pg_ctlcluster 18 main start`, check the data, then `sudo -u postgres pgbackrest --stanza=yzi --type=full backup` (a new timeline starts).

### If R2 is down

Nothing stalls: pgBackRest queues WAL in `/var/spool/pgbackrest` and sends it when R2 answers again. Watch `pg_wal` size; `yzi-health` warns at 2 GB.

## Backup vault (`yzi-pg-vault`)

R2 has no object versioning, and the server's token can delete base backups (only WAL is locked). So a stolen server could erase them. The vault fixes that: the Cloudflare Worker `yzi-pg-vault` (code in `ops/r2-vault/`) runs every 2 minutes on Workers Free (at most 45 R2 calls a run) and copies every WAL file and every finished base backup from `yzi-pg-backup` into a second bucket, `yzi-pg-vault`. **The server holds no token for the vault.** The Worker only adds files there, never deletes, and never overwrites (except the four root info files, which are never used for a restore).

| What | Where |
|---|---|
| Worker code and tests | `ops/r2-vault/plan.js` (pure planner), `worker.js`, `wrangler.toml`; tests run in `npm test` |
| Run status | `vault-status.json` at the root of `yzi-pg-backup`, written after every run |
| Health | `yzi-health-postgres` reads that file (cached 15 min) with the server's backup token: warns when the last clean run is over 2 h old, the last run failed, the oldest uncopied WAL is over 2 h old, or the file is missing or unreadable |
| Daily info copies | `history/<UTC YYYYMMDD>/pgbackrest/...` in the vault: the four info files as they were at the first run of that day |
| Vault read only token | the owner's password manager only, never on the server |

How a run decides (details in `plan.js`): WAL first, in key order, one at a time, with at least half of the run; on a failed WAL copy it stops the WAL part, so the vault never holds a later WAL file ahead of a missing earlier one. Then finished backup folders, strictly oldest first; a folder is finished when `backup.manifest` exists (pgBackRest writes it last, confirmed 2026-11-27), and the vault copies that file last, so its presence in the vault means the whole folder is there. A folder that cannot complete (a failed copy, a `mismatch`) holds back every newer folder until it is fixed; that order is what lets each run check only the newest folder. Keys outside the allowlist are never copied and make the run fail (`rejected`). A key that exists in the vault with another size is never overwritten and makes the run fail (`mismatch`). Each run makes at most `MAX_OPS` (45) R2 calls, about 11 to list and 2 per copied object, so a backlog drains over several runs (`capped`): a 1,279 file full backup takes about 110 runs, 3.7 hours.

Workers Free limits (read 27 Nov 2026): 50 subrequests and 10 ms of CPU per cron run, 5 cron triggers per account, 100,000 requests a day. The 10 ms is the one to watch: read each run's CPU time in the dashboard after the first full backup goes through. If runs get close to it, lower `MAX_OPS` in `wrangler.toml`, or move to Workers Paid (then raise `MAX_OPS`, for example to 9000, and the cron can go back to every 15 minutes).

Known and ignored: the lock probe `pgbackrest/archive/yzi/18-lock-probe.txt` (see `IGNORED_KEYS` in `plan.js`). Delete it after 2026-12-11 and remove it from that list.

### Setting it up (once)

1. The owner, in the Cloudflare dashboard: create the bucket `yzi-pg-vault` (no token for the server), and a token with **Object Read only** on `yzi-pg-vault` alone. Put the token in the password manager. Workers Free is enough (see the limits above).
2. On your computer: `cd ops/r2-vault && npx wrangler login && npx wrangler deploy`.
3. Within a few minutes, check one WAL file reached the vault (thin thread): Workers and Pages, `yzi-pg-vault`, Logs (each run logs one JSON line), or read `vault-status.json` (below).
4. Let it fill (the full and the next differential), then read a run's CPU time and request count in the dashboard.
5. Add the vault's bucket lock: one rule per prefix, 14 days: `pgbackrest/backup/yzi/2`, `pgbackrest/archive/yzi/18-`, `history/`. Add a lifecycle rule "delete after 35 days" **on those same three prefixes only**, never on the whole bucket (a whole bucket rule would delete `archive.info` at day 35 and break every vault restore). Cloudflare's docs say a lock takes precedence over a lifecycle rule; the object is deleted once its lock has ended.
6. Install the health check: `tar -C ops/postgres -cf - . | ssh YZINEW 'mkdir -p /root/yzi-postgres && tar -C /root/yzi-postgres --no-same-owner -xf - && bash /root/yzi-postgres/install-backups.sh'`. (Not `scp -r ops/postgres YZINEW:/root/yzi-postgres`: once that folder exists, scp copies into `/root/yzi-postgres/postgres` and the old scripts stay in use.)
7. Checks (record them in `verify.md`): with the server's token, a put and a delete on `yzi-pg-vault` are refused; a planted junk key in `yzi-pg-backup` shows in `rejected` and is not copied; the vault drill below. Plant the junk at `pgbackrest/backup/yzi/junk.txt` (unlocked, so you can delete it after one run). The spec's example key `pgbackrest/archive/yzi/18-1/junk.txt` sits under the `wal` lock: it could not be deleted for 14 days, and every vault run would fail until then. The planner test covers that exact key offline.

### Everyday

```bash
# On the server: the vault's last run, as the health check sees it
. /usr/local/lib/yzi/r2.sh; R2_ENDPOINT=$(r2_conf_value repo1-s3-endpoint) R2_KEY=$(r2_conf_value repo1-s3-key) \
  R2_SECRET=$(r2_conf_value repo1-s3-key-secret) r2_req GET yzi-pg-backup/vault-status.json /dev/stdout; echo
/usr/local/sbin/yzi-health-postgres            # prints nothing when all is well
```

On your computer: `cd ops/r2-vault && npx wrangler tail` shows runs live.

A Postgres upgrade (or any `stanza-upgrade`) starts WAL under a new archive id (for example `19-2`): add it to `ARCHIVE_IDS` in `ops/r2-vault/wrangler.toml` (`"18-1,19-2"`), update both lock rules (`wal` on `yzi-pg-backup`, and the vault's archive rule) and deploy the Worker again, or every run fails with the new id's folder in `rejected` (which is the reminder).

`yzi-health` warnings from the vault and what they mean:
- `pg-vault-stale`, `pg-vault-fail`: read `vault-status.json` (above) for `error`, `rejected`, `mismatch` and `failed`.
- `pg-vault-backlog`: WAL is not reaching the vault (Worker paused, over its limits, or a failed copy).
- `pg-vault-backup-lag`: a finished base backup is still not complete in the vault after 8 hours. Folders reach the vault strictly oldest first, so one stuck folder holds back every newer one (see the next section).

A run also fails (and `pg-vault-fail` shows `rejected`) while a source WAL backlog spans more than one WAL folder (256 files, at least about 4 hours of WAL at the busiest), because keys more than one folder ahead of the vault are refused until the vault catches up. That only happens after a long Worker outage, which `pg-vault-backlog` already reports; it clears by itself as the backlog drains.

### A backup folder that can never complete (`SKIP_LABELS`)

When `vault-status.json` shows the same folder in `mismatch` or `failed` run after run (for example a wrong copy in the vault that the vault's 14 day lock keeps from being fixed), set it aside so newer backups reach the vault again:

1. Note the label (the folder name, for example `20261130-203000F_20261201-203000D`).
2. In `ops/r2-vault/wrangler.toml`, set `SKIP_LABELS = "<label>"` (comma separated for more than one), then `cd ops/r2-vault && npx wrangler deploy`.
3. The next runs report the label in `skipped`, newer folders go on, and `pg-vault-backup-lag` clears. A skipped set is never usable from the vault, so do not pick it for a restore.
4. Fix the cause. Once the vault's copy is gone (its lock ended and the 35 day rule removed it) or the source folder has expired, remove the label from `SKIP_LABELS` and deploy again.

### Vault restore drill (after setup, then on day 36 after the first fill, then every few months)

In a quiet window, in your own terminal, with the password manager open. Pick a day folder from `history/` and a backup set (label) that the vault holds complete (its `backup.manifest` is there), and a target second after that backup ended.

0. List what the vault holds (read only token only, changes nothing): `ssh -t YZINEW "bash /root/yzi-postgres/restore-drill.sh --vault --list"`. It prints the `history/` days, the complete sets with the time each ended, and the vault's own `vault-status.json`. Pick a set under 33 days old, then a `history/` day after that set ended (a day's copy is taken at about 00:00 UTC, so it lists only sets that ended the day before or earlier).
1. In the Cloudflare dashboard, create a **temporary** token with Object Read and Write on `yzi-pg-vault` only.
2. `ssh -t YZINEW "bash /root/yzi-postgres/restore-drill.sh --vault --history <YYYYMMDD> --set <label> --target '<YYYY-MM-DD HH:MM:SS+00>'"`
   It asks for the R2 account id, the vault read only token, the passphrase and the temporary token. It builds its config from `pgbackrest.conf.example` (not the server's), copies the four `history/<day>/` info files over the vault's root keys, runs `pgbackrest verify --set=<label>` against the vault (only that set, so an older set the 35 day rule has partly aged out cannot fail a good drill), restores the set to the target second into the scratch cluster, and checks the marker rows. On a rebuilt machine with no live database it skips the marker comparison and says so.
3. Delete the temporary token as soon as the drill says so. Paste the evidence lines into `verify.md`.

Never run two drills at once: this scratch cluster and the broken migration drill both use port 5433.

### Restore after a break in

The server's own keys and files can no longer be trusted. Everything below happens from a clean computer, or a freshly built server.

1. **Work from a clean computer, never the compromised server.** Do not use any key that was on the server.
2. Wait for the Worker to catch up: the **vault's own** `vault-status.json`, read with `restore-drill.sh --vault --list` (never the copy in `yzi-pg-backup`, which the attacker can forge), shows `backlogWal` 0, usually within minutes. WAL still locked in `yzi-pg-backup` then reaches the vault, which keeps the loss to about a minute. Then:
   - pause the Worker (Workers and Pages, `yzi-pg-vault`, Settings, Triggers: remove the cron), so it stops copying anything new the attacker writes and cannot put newer info files back at the root;
   - pause the vault's 35 day lifecycle rule (R2, `yzi-pg-vault`, Settings, Object lifecycle rules), so it does not age out the backups you need while you work.
3. Choose with `--vault --list`: a backup set that ended **before** the break in and is under 33 days old, then the latest `history/` day that is before the break in and after that set ended. Anything written into `yzi-pg-backup` after the break in may have reached the vault.
4. Build or clean a server, install PostgreSQL 18 and pgBackRest (`ops/postgres/provision.sh`), copy `ops/postgres` up, then run the vault drill above (with a target second just before the break in). When the drill matches, do a real restore the same way (see *A real restore*), with `--config` pointing at the drill's config built from the vault.
5. After the restore: new R2 tokens for `yzi-pg-backup`, a new passphrase (`pgbackrest-setup.sh`), a fresh full backup, the Worker's cron back on and the vault's lifecycle rule back on.
