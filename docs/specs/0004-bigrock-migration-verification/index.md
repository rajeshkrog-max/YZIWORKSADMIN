# 0004. BigRock migration verification: evidence script, drill, recovery runbook and the Razorpay webhook

**Date**: 2026-11-27
**Status**: Proposed

## Summary

The move to the BigRock server (`ssh YZINEW`) on 22 Nov worked, but the only proof is a chat log. This spec adds a script that checks every item on the 23 Nov plan's infrastructure list and writes a dated evidence file (plus a PDF for Jira), a carefully guarded restart and reboot drill, and a recovery runbook a second person can follow. Checking turned up gaps that are fixed here too: the Razorpay webhook the docs promise was never built (child spec below), the tenant app signs logins with a fallback secret, reverse DNS for mail is wrong, and the docs still describe the old Bluehost server.

## Structure

- [0004-razorpay-webhook.md](0004-razorpay-webhook.md): build `POST /api/sera/payment/webhook` (signed, safe to repeat) so Razorpay can tell the server about paid and failed payments; supports AC-10.
- This file: the verification script, the drill, the data comparison, the runbook and the close out; AC-1 to AC-9 and AC-11 to AC-15.

**Cross child contract**: the webhook writes `verifiedVia: 'webhook'`, `webhookAt` and `lastFailure` on order records. The evidence script reports only counts of orders carrying those fields, never order or payment ids.

## Requirements

**User stories**:
- As Vaibhav (technical sign off), I want one command that proves the BigRock move is complete so that I can sign the migration off with evidence, not "the domain loads".
- As the business (Anurag, Shivam), I want a dated document showing every plan item as passed, open or deliberately not done, so that nothing launch critical is dropped silently.
- As a future second technical owner, I want a runbook that tells me how to get in and bring the platform back so that recovery does not depend on one person or one computer.

**Acceptance criteria** (the contract):
- **AC-1** (evidence file): `node scripts/verify-host.mjs` writes `docs/evidence/<YYYY-MM-DD>-bigrock-migration.md` (date in IST). It has one section per plan bullet, in the plan's own words from `PLAN_BULLETS`. Each row is `PASS`, `FAIL`, `INFO`, `OPEN`, `NOT DONE`, `FROZEN` or `SEE FEATURE <n>`. The exit code is 1 only when an automated row is `FAIL`. A rerun replaces the automated sections and keeps the manual block and the frozen data block byte for byte.
- **AC-2** (DNS and routing): each name in `HOSTNAMES`, looked up through 1.1.1.1 and 8.8.8.8, resolves as configured.
  - Proxied names land inside the Cloudflare ranges trusted by the server's `yzi-cloudflare` Apache conf.
  - DNS only names land on `64.247.186.129`: `mail.youngzoneindia.com`, the two level `www.<tenant>.yziworks.com` names and `www.work(s).youngzoneindia.com`.
  - Each name answers its expected status or redirect: `www` goes to the apex, `work`/`works` give a 301 to `https://yziworks.com`, tenant subdomains give 200.
  - Any `ServerName` or `ServerAlias` from `apache2ctl -S` that is missing from `HOSTNAMES` is a `FAIL`.
- **AC-3** (SSL):
  - Every web name in `HOSTNAMES`, connected straight to `64.247.186.129` with that name as SNI, presents a valid certificate with at least 14 days left.
  - Every proxied name's public certificate is valid.
  - `mail.youngzoneindia.com:993` presents a valid certificate for that name (`OPEN`, not `FAIL`, if this computer cannot reach port 993).
  - The certbot timer (unit name read on the box) is active.
  - `certbot renew --dry-run` passes. It runs only when every `/etc/letsencrypt/renewal/*.conf` uses `authenticator = webroot` and has no `pre_hook` or `post_hook`; otherwise the row is `OPEN` with the reason.
  - The operator ticks that both Cloudflare zones show SSL mode Full (strict).
- **AC-4** (real visitor IP): two IPv4 requests are sent with a browser user agent. The first reads `ip=` from `https://yziworks.com/cdn-cgi/trace`. The second requests `https://yziworks.com/?verify=<random hex>`, and that line appears in the yziworks.com `CustomLog` with the same IP. The vhost `LogFormat` uses `%a`. The evidence says "caller IP matched" and never prints the IP. If Cloudflare challenges the request, the row is `OPEN`.
- **AC-5** (health):
  - `/api/sera/health` answers `ok`. The build row is `PASS` when the live build id starts with the local `git rev-parse --short HEAD`, otherwise `INFO` with both ids.
  - `apache2`, `php8.5-fpm`, `mariadb`, `dovecot`, `postfix`, `opendkim`, `fail2ban`, `yzi-backend`, `yzi-web` and `yzi-portal-api` are active and enabled.
  - `yzi-backup.timer`, `yzi-health.timer` and the certbot timer are active.
  - Ports 4005, 3001, 4000 and 8088 listen on loopback only.
  - ufw is active and allows exactly 22, 80, 443 and 993. Port 25 is not needed: MX is Microsoft 365 and Postfix sends from loopback only.
  - `node scripts/smoke-live.mjs` exits 0.
- **AC-6** (restart drill): `--drill` refuses unless every condition below holds.
  - It runs in a real terminal (`process.stdin.isTTY`; PowerShell or Windows Terminal, not Git Bash mintty).
  - The manual rows "BigRock console login tested" and "BigRock snapshot taken today" are ticked.
  - The operator types `reboot`.

  The live work guard runs on the server and returns only three counts. It is checked before the kill and again before the reboot; any count above zero aborts with nothing changed.

  Then:
  - With `Restart=always` on `yzi-backend` (otherwise the row is `FAIL` and the script runs `systemctl start yzi-backend`), `systemctl kill -s KILL yzi-backend` is followed by `127.0.0.1:4005/health` answering within 60 s.
  - After `systemctl reboot`, ssh (port 22 polled, failed connects tolerated), every AC-5 service and timer, ufw and the public health check are back within 5 min.
  - Every time is recorded to the second, and a full read only pass follows.
  - If no snapshot can be taken in the BigRock panel, the reboot part stays `OPEN` and only the kill runs.
- **AC-7** (data present and intact, frozen once): `--baseline` runs only while YZIVPS answers and writes `docs/evidence/<date>-data-baseline.md`, which it never overwrites. It compares YZIVPS and BigRock:
  - sha256 of every file under `/home/yzi/yzi-backend/server/data`, `/var/www/yziworks.com/public` and `/var/www/youngzoneindia.com/public_html` (excluding `wp-content/cache`)
  - message counts per Maildir under `/var/mail/vhosts`
  - exact `COUNT(*)` per table in every database except `mysql`, `information_schema`, `performance_schema` and `sys`

  Rules:
  - A YZIVPS file with mtime before `CUTOVER` (`2026-11-22T11:00:00Z`) must be on BigRock with the same hash, or the row is `FAIL`.
  - Two exceptions are `INFO`: a file whose YZIVPS hash equals the copy in `/home/yzi/backups/sessions-before-datefix-*` on BigRock (the 22 Nov report date fix), and a path matching `MAY_BE_GONE`.
  - Files only on BigRock are `INFO`.
  - A table passes when the BigRock count is at least the YZIVPS count; `*_options` tables are `INFO`.
  - Maildirs pass when the BigRock count is at least the YZIVPS count.
  - `mariadb-check --all-databases` on BigRock reports no errors, and every JSON file in `server/data` parses.
  - The same file records a sha256 manifest of the 21 Nov 21:32 backup set on YZIVPS and confirms the same hashes inside `/home/yzi/archive-old-server` on BigRock.

  Every later evidence run shows this as `FROZEN <date>` with a link.
- **AC-8** (separation and permissions):
  - The run user of `yzi-backend`, `yzi-web`, `yzi-portal-api`, `php8.5-fpm` and the :8088 PHP API is recorded, and no Node service runs as root.
  - User `yzi` cannot read `wp-config.php`.
  - Every MariaDB application user (from `mysql.db` and `mysql.user`, cross checked against `DB_USER`/`DB_NAME` in `wp-config.php`) holds grants on its own database only and nothing beyond `USAGE` on `*.*`.
  - Every app env file is mode 600 and owned by its app user.
  - `server/data` and `/home/yzi/archive-old-server` are not group or world readable.
  - `https://yziworks.com/.env`, `/server/data/` and `/.git/config` answer either a non 200 status or a body byte identical to `/` (the single page app fallback).
  - A random `sessionId` gets 404 from `/api/sera/session` and `ready:false` from `/api/sera/get-report`.
  - `JWT_SECRET` is at least 32 characters and the same in every env file of the services that read it. The evidence shows `match` and the length, never the value.
- **AC-9** (login): manual rows, each with the operator's own time stamp:
  - a Google sign in on `yziworks.com/meet-sera` succeeds;
  - a WhatsApp OTP sign in succeeds, with seconds to arrival recorded;
  - one tenant app login on a tenant subdomain succeeds after the `JWT_SECRET` change.

  No number or email is written, and no interview is reserved.
- **AC-10** (Razorpay): the webhook from the child spec is live and configured in the Razorpay dashboard (live mode).
  - A real ₹249 payment by Vaibhav shows the `payment.captured` delivery as 200 in the dashboard.
  - A deliberately failed attempt shows `payment.failed` as 200.
  - The script counts at least one order with `verifiedVia: 'webhook'` or `webhookAt` set, and at least one with `lastFailure` set (counts only).
  - The ₹249 is refunded from the dashboard and the refund is ticked.
- **AC-11** (email and mail):
  - A live contact form message arrives (Resend).
  - A Postfix test mail sent from the server arrives in an outside inbox; the operator pastes only the `spf=`, `dkim=` and `dmarc=` result tokens, and all three read `pass`.
  - An IMAPS login to one legacy mailbox succeeds (manual).
  - Reverse DNS of `64.247.186.129` (through 1.1.1.1) is `mail.youngzoneindia.com`, and that name resolves back to the IP. If BigRock cannot set it before 1 Dec, the row stays `OPEN` with the ticket number.
- **AC-12** (runbook): `docs/runbook/recovery.md` covers:
  - access: who, from where, and where the offsite key and login copy lives (never the secret), with the date it was used from a second device;
  - the service map: units, ports, users, env file paths, config paths under `/etc`;
  - restarting each service;
  - redeploying (`scripts/deploy-yzivps.sh`);
  - restoring (pointing at feature 5);
  - DNS and Cloudflare;
  - the BigRock panel console and snapshots;
  - rolling back the `JWT_SECRET` change.

  It names Vaibhav as technical owner and shows the second owner slot as `OPEN`. A full rebuild on a fresh VPS is a follow up, not part of this runbook.
- **AC-13** (rollup):
  - Every bullet of the plan's "Existing platform & infrastructure verification" list appears.
  - Bullets owned by features 5 and 7 show that feature's scope status and link.
  - Secret rotation shows `NOT DONE (owner decision 2026-11-27)`.
  - The second owner shows `OPEN`.
  - The Vapi webhook row shows `SEE FEATURE 7`, with the note that no accepted Vapi webhook call has reached BigRock since 22 Nov.
- **AC-14** (redaction, PDF and sign off):
  - Row details are built only from typed slots (count, seconds, hostname, enum, hashed id, configured text) and never from command output.
  - `--check-redaction <file>` scans an evidence file, manual block included, and exits 1 on any email, phone number, UUID, IPv4 or IPv6 address, `KEY=value` pair, or Razorpay `order_`/`pay_` id. The operator runs it before every commit.
  - `--pdf` renders the rows and the manual block through a small HTML template to `docs/evidence/<date>-bigrock-migration.pdf` with headless Edge or Chrome.
  - The manual block ends with Vaibhav's sign off line and date.
- **AC-15** (docs and old host):
  - `AGENTS.md` and `server/AGENTS.md` name BigRock (`YZINEW`, `64.247.186.129`), the Cloudflare proxy with Full (strict), `yzi-portal-api`, the :8088 PHP API and the Razorpay webhook.
  - `docs/dns/*.zone`, sorted by name and type with TTLs and comments stripped, equal a fresh Cloudflare export treated the same way.
  - YZIVPS is cancelled at Bluehost only after AC-7 is frozen with no `FAIL`, and the manual block records the date.

## Decision

**Chosen option**: Option 2: Read only Node script plus a manual block, with separate flags for the one shot baseline and the guarded drill.

`scripts/verify-host.mjs` runs from this computer over ssh to `YZINEW` and `YZIVPS`. It checks everything a machine can check, and keeps the human checks (phone OTP, inbox results, dashboard settings, refunds) as ticked rows in a preserved manual block.

Settled details:
- **Cloudflare proxy stays on**; this feature verifies its companions (Full (strict), real IP restore) and corrects the docs.
- **Data baseline**: YZIVPS compared in place by hashes and counts, written once and frozen; then YZIVPS is deleted.
- **Drill**: `kill -9`, then one reboot at any hour, behind the guard (checked twice), a console test and a snapshot.
- **`JWT_SECRET`**: set now, after finding out which services read it. Secret rotation is out of scope by the owner's decision.
- **Razorpay webhook**: built in this feature (child spec) and proven with one real payment, one failed attempt and a refund.
- **Reverse DNS**: set to `mail.youngzoneindia.com` in the BigRock panel through the browser, with a ticket as fallback.
- **Owners and access**: Vaibhav signs off alone; the second owner is open. An offsite key copy guards against losing this computer.
- **Hostnames**: every name in both zones. **Evidence**: in the repo plus a PDF for Jira.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Code layout**:
- `scripts/verify-host.mjs`: the command line entry.
- `scripts/verify-host/config.js`: `PLAN_BULLETS`, `HOSTNAMES`, `SERVICES`, `TIMERS`, `LOOPBACK_PORTS`, `UFW_ALLOWED`, `DATA_TREES`, `CUTOVER`, `MAY_BE_GONE` (`server/data/reservations/**`, `wp-content/cache/**`, `wp-content/upgrade/**`, `**/*.log`), `ORIGIN_IP`, the ssh aliases, and the browser paths `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` and `C:\Program Files\Google\Chrome\Application\chrome.exe`.
- `checks.js`, `report.js`, `redact.js` and `guard.js`: pure functions with unit tests.
- `remote/<section>.sh`: read only bash run as `ssh <host> bash -s < file`, one per section, printing `key=value` lines.
- `remote/drill/*.sh`: the only scripts that change state, reachable only from `--drill`.

**Shapes**:
- `Row`: `{ id: '<bullet>.<check>', bullet: key of PLAN_BULLETS, check: string, status: 'PASS'|'FAIL'|'INFO'|'OPEN'|'NOT DONE'|'FROZEN'|'SEE FEATURE', detail: Slot[] }`.
- `Slot`: `{ count } | { seconds } | { host } | { enum } | { hashId } | { text: key of a fixed string in config }`.
- Evidence file layout, in order:
  1. header (date, build ids, host)
  2. rows grouped by bullet
  3. drill timings
  4. `<!-- frozen:data -->` link and summary
  5. `<!-- manual:start -->` … `<!-- manual:end -->` (seeded once from a template; ticked `[x]` counts as `PASS` in the rollup, unticked as `OPEN`; never affects the exit code; operator sign off line inside)
  6. `<!-- manual:added -->`, where rows added to the template later are appended, so the original block is never edited

**Interface surface** (command line; the HTTP surface is in the child spec):

| Command | Does | Changes state | Key failures |
|---|---|---|---|
| `node scripts/verify-host.mjs` | all read only checks, writes the evidence file | no | exit 1 on any automated `FAIL`; ssh unreachable makes every server row `FAIL` with the reason |
| `… --baseline` | the AC-7 comparison and the 21 Nov manifest, written once | no | refuses if the baseline file exists or YZIVPS does not answer |
| `… --drill` | preconditions, guard, kill, guard, reboot, timings, full pass | yes | any precondition or guard failure aborts with nothing changed |
| `… --check-redaction <file>` | scans a file for personal data patterns | no | exit 1 and the line numbers |
| `… --pdf` | renders the current evidence to PDF | no | no browser found: message only |

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| file name | date | run time in `Asia/Kolkata` |
| AC-1 | bullet texts | `PLAN_BULLETS`, copied word for word from `docs/New features till 30/YZI_Works_Product_Team_Phase_1_Phase_2_Plan.pdf` page 3 |
| AC-2 | hostname list | names (not IPs) from `docs/dns/*.zone` plus `apache2ctl -S`, confirmed once by Vaibhav in build task 3 |
| AC-2 | Cloudflare ranges | the trusted proxy lines of the `yzi-cloudflare` Apache conf |
| AC-3 | days left | `tls.connect({ host: ORIGIN_IP, servername })` `valid_to` |
| AC-3 | certbot unit, dry run allowed | `systemctl list-timers` and `/etc/letsencrypt/renewal/*.conf` |
| AC-4 | caller IP, log file, format | `cdn-cgi/trace` over IPv4; `CustomLog` and `LogFormat` lines of the yziworks.com vhost |
| AC-5 | build ids | `/api/sera/health` `.build`; `git rev-parse --short HEAD` |
| AC-6 | guard counts | `remote/drill/guard.sh`, the node snippet from step 4/6 of `scripts/deploy-yzivps.sh` (live call under 30 min, report running under 10 min, ended call without report under 24 h), printing three numbers; `guard.js` holds the same rules for unit tests |
| AC-6 | restart policy, main pid | `systemctl show -p Restart,MainPID yzi-backend` |
| AC-7 | cutover | `CUTOVER = '2026-11-22T11:00:00Z'` (the migration session began at 11:07 UTC) |
| AC-7 | difference id | first 8 hex of sha256 of the relative path (session ids grant access and must not reach the repo) |
| AC-8 | env file paths, readers of `JWT_SECRET` | `systemctl show -p EnvironmentFiles,WorkingDirectory,User` per unit, plus `grep -l JWT_SECRET` over each service's built code (build task 6) |
| AC-8 | JWT match | sha256 of the parsed value per file, computed on the server (last assignment wins, quotes stripped, as systemd reads it) |
| AC-10 | webhook counts | `verifiedVia`, `webhookAt`, `lastFailure` fields from the child spec |
| AC-11 | PTR | `dns.Resolver` with servers `1.1.1.1`, `8.8.8.8` |
| AC-12 | offsite copy location | named by Vaibhav in build task 9 |
| AC-13 | feature statuses | the At a glance table in `docs/scope/index.md` |

**Key invariants**:
- A plain run executes only `remote/<section>.sh` files: `cat`, `stat`, `find`, `sha256sum`, `systemctl is-active|is-enabled|show|list-timers`, `ss`, `ufw status`, `apache2ctl -S`, `mariadb -N -e 'SELECT …'`, `mariadb-check` and the gated `certbot renew --dry-run`. Code review of that folder is the read only proof. `smoke-live.mjs` sends empty POSTs that the backend rejects, as it does on every deploy.
- No personal data, secret value, session id, IP address, phone number, email address, order id or payment id appears in the evidence, the PDF or the console.
- MariaDB is reached as root over the unix socket (`sudo mariadb`); the script holds no database password.
- The manual block and the frozen data block survive every rerun byte for byte.
- The drill has no force flag.

**Security model**: the script runs with the operator's own ssh keys (root on both hosts) from this computer and installs nothing on either server. Evidence is safe to commit after `--check-redaction` passes. `JWT_SECRET` is generated and written on the server only (`openssl rand -base64 48`). Sera sessions stay readable by anyone holding the random `sessionId` (existing design, recorded as such).

**Configuration required**:
- `JWT_SECRET` (server only, in every env file of the services found to read it, same value).
- `RAZORPAY_WEBHOOK_SECRET` (server `.env`, see the child spec).
- `VERIFY_HOST`, `VERIFY_OLD_HOST` (optional, local): override `YZINEW` and `YZIVPS`.

**Critical test scenarios** (`node --test`, pure modules):
- Happy path: a complete set of fake section outputs renders every plan bullet with the right status; exit 0, verifies **AC-1**, **AC-13**.
- Rerun: a file with a filled manual block, an added row and a frozen block is regenerated; all three are unchanged and the new row lands in `manual:added`, verifies **AC-1**, **AC-7**.
- Failure: one service `inactive` gives `FAIL` and exit 1; an unticked manual row gives `OPEN` and exit 0; unreachable ssh fails every server row, verifies **AC-1**, **AC-5**.
- Guard: a live call 5 min old blocks; one 40 min old does not; a report running 3 min blocks, verifies **AC-6**.
- Data rules: a file older than cutover with a changed hash gives `FAIL`; the same file matching the date fix copy gives `INFO`; a missing reservation gives `INFO`; a lower table count gives `FAIL`; a changed `wp_options` count gives `INFO`, verifies **AC-7**.
- Redaction: slots cannot carry free text; the scanner flags an email, a phone number, a UUID, `203.0.113.7`, `2606:4700::1`, `KEY=abc`, `order_Abc123` and `pay_Abc123`, verifies **AC-14**.
- Hostname drift: a vhost name missing from `HOSTNAMES` gives `FAIL`, verifies **AC-2**.
- SPA fallback: a 200 body equal to `/` passes; a body containing `DB_PASSWORD` fails, verifies **AC-8**.

## Build plan

Tracer Bullet: one thin thread through every layer first, then thicken one strand at a time. The baseline comes second because YZIVPS is temporary. `JWT_SECRET` and the webhook come before the drill, so the drill also proves them through a reboot.

1. Thin thread: `scripts/verify-host.mjs` plus `config.js`, `report.js`, `redact.js` and one `remote/services.sh`. It runs the health check and the `yzi-backend` active check, seeds and preserves the manual block, writes the file and sets the exit code. Add the unit tests for rendering, preservation and redaction, plus `--check-redaction`, and add `"scripts/**/*.test.js"` to the `npm test` glob, satisfies **AC-1**, **AC-14**.
2. `--baseline`: data comparison and 21 Nov manifest, run once now while YZIVPS exists, satisfies **AC-7**.
3. DNS, routing, origin and public certificates, IMAPS certificate, gated certbot dry run, real visitor IP, vhost drift; Vaibhav confirms `HOSTNAMES` once, satisfies **AC-2**, **AC-3**, **AC-4**.
4. Services, timers, loopback ports, ufw, build id, smoke, satisfies **AC-5**.
5. Separation and permissions checks, satisfies **AC-8**.
6. `JWT_SECRET`:
   1. On the server, find which services read it, and whether `yzi-web` inlines it at build time or the :8088 PHP API checks the same tokens. If either is true, stop and ask before changing anything.
   2. Back up each env file as `.bak-<stamp>`, set the value with a fixed script that keeps mode and owner, and restart the readers.
   3. Log in once on a tenant subdomain.

   Satisfies **AC-8**, **AC-9**.
7. Razorpay webhook: build, test and deploy per [0004-razorpay-webhook.md](0004-razorpay-webhook.md) through `scripts/deploy-yzivps.sh`; configure the live dashboard webhook; run the paid and failed payments, then refund, satisfies **AC-10**.
8. Set the reverse DNS in the BigRock panel (browser; ticket if missing) and add the PTR check, satisfies **AC-11**.
9. `docs/runbook/recovery.md`: make the offsite key and login copy, record where it lives, log in once from a second device, test the BigRock console login, satisfies **AC-12**.
10. `guard.js`, `remote/drill/*`, `--drill`: take a BigRock snapshot, then run the drill once, satisfies **AC-6**.
11. Manual proofs: Google and WhatsApp sign in, contact form, Postfix test tokens, IMAPS login, Cloudflare Full (strict) on both zones, satisfies **AC-3**, **AC-9**, **AC-11**.
12. Rollup rows and `--pdf`; final full run, `--check-redaction`, sign off line, commit the `.md` files and the `.pdf`, attach the PDF to the Jira card, satisfies **AC-1**, **AC-13**, **AC-14**.
13. Close out: refresh `docs/dns/*.zone` from a Cloudflare export; run `/sync` for `AGENTS.md` and `server/AGENTS.md`; cancel YZIVPS at Bluehost and tick the date, satisfies **AC-15**.

## Consequences

**Positive**:
- The plan's infrastructure list gets a dated, repeatable answer; the same command works after any future host change.
- Payments gain a second confirmation path that does not depend on the candidate's browser.
- Four real defects get fixed: the missing webhook, the fallback login secret, the mail reverse DNS and the stale docs.
- Recovery no longer depends on this one computer.

**Negative / tradeoffs**:
- The reboot takes WordPress, mail and the tenant app down for about a minute, and the guard covers Sera only.
- Setting `JWT_SECRET` signs out every current tenant app login once.
- New payment code ships three days before launch.
- The ₹249 test costs Razorpay's fee even after the refund.
- After YZIVPS is deleted, the data comparison can never run again; only the frozen result remains.
- `HOSTNAMES`, `SERVICES` and the remote scripts are hand kept; the drift check catches new vhosts but not new services.
- The script needs root ssh on both hosts, so only an owner can run it.
- Secret rotation and a second named owner stay open on 1 Dec by decision.

**Neutral**:
- `npm test` also runs the script's unit tests, so a broken verification module also stops a deploy.
- The deploy script keeps its own inline copy of the guard rules.

## Follow-up

- [ ] Name a second authorised technical owner (business decision for Anurag or Shivam) and give them their own ssh key and panel access.
- [ ] Secret rotation stays with feature 10; revisit after 1 Dec.
- [ ] Full rebuild on a fresh VPS (config inventory exists in the runbook; a tested rebuild does not).
- [ ] `scripts/pull-yzivps-backup.sh` still hardcodes `HOST=YZIVPS`; feature 5 should point it at BigRock before YZIVPS is deleted.
- [ ] Switch `scripts/deploy-yzivps.sh` to the shared guard rules so they exist once (touches working deploy code, so only with your OK).
- [ ] Sera session reads rely on the unguessable `sessionId` alone; whether that is enough once the marketplace shares accounts belongs to feature 15.
- [ ] Feature 7 must prove a real Vapi call reaches BigRock with the right webhook secret; none has since 22 Nov.
- [ ] If the Apache access log lacks a request duration (`%D`), the Cloudflare 100 s proxy timeout cannot be measured; consider adding it.
