# Verify: Marketplace data model · spec 0006 · updated 2026-11-29
_Steps derived from spec 0006 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Slice 1 (the core thread) was built and deployed on 29 Nov 2026 (build `49cac3b+local-20261129-1525`). Steps for slices 2 to 5 are added when those slices land. No HTTP route uses these tables yet (features 15 and 17 add them), so every step below is a command, not a page.

## Commands

- [x] `npm test` → `ℹ fail 0`; `server/db/marketplaceModel.test.js` (15 tests), `netlify/lib/marketplace/*.test.js` (25) and `server/db/legacySera.test.js` (2) all pass → AC-1 to AC-17, AC-18 (offline part)
- [x] In `server/db/marketplaceModel.test.js`, the AC-1 test → every table owned by `yzi_owner`, and no migration contains `DROP`, `RENAME` or a column type change → AC-1
- [x] `ssh YZINEW 'sudo -u yzi psql -X -At "postgresql://yzi_app@localhost/yzi_marketplace?host=/var/run/postgresql" -c "SELECT migration_name FROM _prisma_migrations"'` → fails with permission denied (the app cannot read migration history); as `yzimigrate`, the same query lists `20261129000000_marketplace_core` as applied → AC-1
- [x] On the server as `yzi_app`: `SELECT slug, label, sort_order FROM tags WHERE kind = 'engagement_type' ORDER BY sort_order` → the ten types `full_time` … `hyperlocal`, labels and order as in the spec → AC-2
- [x] On the server as `yzi_app`: `UPDATE activity_log SET action = action`, `DELETE FROM activity_log`, `TRUNCATE activity_log` → each `permission denied for table activity_log`; `DROP TABLE tags` → `must be owner`; `CREATE TABLE x()` → `permission denied for schema public` → AC-8
- [x] `scp ops/postgres/model-server-check.mjs ops/postgres/model-server-check.sh YZINEW:/tmp/ && ssh YZINEW 'bash /tmp/model-server-check.sh'` → four `PASS` lines (AC-5 twenty parallel applies, AC-10 two parallel saves, AC-11 open move racing a suspension, AC-8), then `schema check_0006 dropped`; the live tables are untouched → AC-5, AC-8, AC-10, AC-11, AC-18
- [x] On the server: `SELECT last_value FROM opportunities_ref_seq` → `1001` before the first opportunity; after a title change in a test, `ref` is unchanged and `slug` follows the title → AC-16
- [x] On the server: `MARKETPLACE_OWNER_EMAILS` is set in `/home/yzi/yzi-backend/.env` (mode 600) → AC-17 has an owner
- [x] Legacy snapshot: `sudo -u yzi env $(grep -E '^MARKETPLACE_DATABASE_URL=' .env) /opt/node/bin/node scripts/mark-legacy-sera-users.mjs` run again → `inserted: 0`; `SELECT count(*) FILTER (WHERE legacy_sera_user), count(*) FILTER (WHERE email_verified_at IS NOT NULL OR phone IS NOT NULL) FROM users` → the legacy count, and `0` verified or with a phone among the snapshot rows → AC-4 (call 7)

## Value sourcing (slice 1 rows)

- [x] Actor: a change made by an admin logs `actor_kind admin` with their id; the suspension cascade logs `system` with no id; a hidden row reopened by a candidate's apply logs `system` with the candidate's id → Value sourcing "Any write"
- [x] Admin check: a user with an active grant but no `email_verified_at` resolves as not admin; the owner email typed without Google resolves as not owner → "Admin check", AC-17
- [x] `email_verified_at`: `upsertOnSignIn` with `emailVerified: false` never sets it, a later call with `true` does → "Sign in"
- [x] `phone`: `setVerifiedPhone` with `msg91Verified: false` answers 422 `phone_not_verified` and stores nothing; `98765 43210` is stored as `+919876543210`; the log row names `phone` with no values → "Sign in", AC-3
- [x] Age: birth date `2008-11-29` passes on India date `2026-11-29`, also at 23:30 UTC on 28 Nov; `2008-11-30` fails; born 29 Feb turns 18 on 1 Mar → "Profile save, matchable: Age", AC-4
- [x] Legacy exemption: legacy user with no birth date and no verified email gets `age_rule`, with a verified email gets a profile → "Profile save: Existing user"
- [x] `ref` from the sequence, `slug` from title and city, first status by creator (admin `draft`, employer `submitted`) → "Opportunity create"
- [x] `masked_label` default "A Pune Logistics company", and an employer member cannot change `show_name` → "Employer create"
- [x] Public face: for `show_name` false the guest JSON has the masked label in place of the name in title, description and slug, and no `employer_id`, website or GSTIN → "Public opportunity: Employer shown"
- [x] Public or not: `apply_by` yesterday (India time) answers `not_open` and the opportunity is absent from `listPublic` → "Public opportunity: Public or not"
- [x] Candidate read: an `admin_suggested` row at `shortlisted` is absent from `listOwn` until the candidate applies or it is submitted → "Candidate read"
- [x] Employer read: only rows with `submitted_to_employer_at`, only matchable candidates with `share_with_employers`; withdrawing that consent removes the row from the employer's list → "Employer read"
- [x] Interview: moving to `interviewing` without `interviewAt` answers 422 `invalid` `interview_at` → "Interview"
- [x] Cascade: suspending an employer pauses exactly its `open` opportunities, versions +1 → "Cascade"
- [x] Version: a save with an old version answers 409 `stale_version` and changes nothing → "Version check"
- [x] Log: changed columns only, never `id`, `created_at`, `updated_at`, `version`; personal fields named without values → "Log"

## Acceptance-criteria coverage

- AC-1 … npm test (AC-1 test), migrate deploy on the server, the `_prisma_migrations` step
- AC-2 … npm test (AC-2 test), the server tags query
- AC-3 … npm test (AC-3 test), value sourcing "phone"
- AC-4 … npm test (AC-4 test, age unit tests), legacy snapshot step, value sourcing "Age" and "Legacy exemption"
- AC-5 … npm test (AC-5 tests), server check (twenty parallel applies)
- AC-6 … slice 4 (engagements table not built yet)
- AC-7 … npm test (happy path log rows, rollback test), value sourcing "Log"
- AC-8 … npm test (AC-8 test), server permission step, server check
- AC-9 … npm test (AC-9 test, transitions unit tests)
- AC-10 … npm test (AC-10/11 test), server check (two parallel saves)
- AC-11 … npm test (AC-10/11 test), server check (open move racing a suspension)
- AC-12 … npm test (projection unit tests, AC-12 database test)
- AC-13 … npm test (AC-12/13/17 test); guardian part in slice 2
- AC-14 … slice 2 (erasure)
- AC-15 … slice 2 (view audit)
- AC-16 … npm test (AC-16 test), server sequence step
- AC-17 … npm test (AC-17 tests), owner email step
- AC-18 … npm test (offline), server check (the server run)
- AC-19 … slice 3 (assessments)

## Evidence

- 2026-11-29, server check on BigRock (Postgres 18.7), schema `check_0006`, as `yzi_app`:
  `PASS AC-5 twenty parallel applies (ok 1, rows 1, other errors 0)` ·
  `PASS AC-10 two parallel saves at one version (ok 1, stale 1, version 1→2)` ·
  `PASS AC-11 open move racing a suspension (15 rounds, opened then paused 1, refused 14, open under suspended 0)` ·
  `PASS AC-8 yzi_app cannot update, delete or truncate activity_log`; schema dropped, no default privileges left behind.
- 2026-11-29, legacy snapshot: 45 sessions read, 29 distinct emails, 29 inserted, second run 0 inserted; none verified, none with a phone.
- 2026-11-29, `/check verify` (slice 1): every step above run again and passed. `npm test` 343 tests, 342 pass, 0 fail, 1 skip (the Windows only SIGTERM test). Server: migration history refused to `yzi_app`, both migrations finished for `yzi_owner`; ten engagement types live; the five permission probes refused; `opportunities_ref_seq` at 1001 with no opportunities yet; owner email set, `.env` mode 600; legacy rerun inserted 0 (29 legacy rows, none verified or with a phone); the server check gave the same four `PASS` lines and dropped its schema. Value sourcing rows with no direct test were run in a PGlite scratch script as `yzi_app`: typed sign in leaves `email_verified_at` empty and Google sets it; admin and owner changes log their own kind and id; the cascade logs `system` with no id; an employer member creates `submitted`, an admin `draft`, a pending employer gets 422 `invalid_transition`; `listPublic` on 29 Nov keeps `apply_by` 29 Nov and drops 28 Nov.

## Slice 1 follow on: one account, every way in (tasks 7a, 7b) · added 2026-11-29

Built and deployed on 29 Nov 2026 (build `49cac3b+local-20261129-1630`). `upsertOnSignIn` is gone, so the "Sign in" value sourcing line above (it names `upsertOnSignIn`) is replaced by the steps below. No route calls these functions yet (feature 15 adds them), so every step is a command or a test.

### Commands

- [ ] `npm test` → `ℹ fail 0`; in `server/db/marketplaceModel.test.js` the tests "slice 1, one account, every way in" and "call 21: a legacy typed user is proven only by a Sera session signed in with Google" pass → AC-3, AC-4, AC-17, AC-20, AC-18 (offline part)
- [ ] As `yzimigrate` on the server: `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'sessions_revoked_at'` → `timestamp with time zone`, nullable; `_prisma_migrations` lists `20261129120000_sign_in_linking` as finished → AC-1
- [ ] `prisma/migrations/20261129120000_sign_in_linking/migration.sql` holds only `ADD COLUMN` (no `DROP`, `RENAME` or type change); the AC-1 test agrees → AC-1
- [ ] Server check (`bash /tmp/model-server-check.sh`, as in slice 1) → the same four `PASS` lines; its owner and candidate now sign in through `signInWithGoogle`, which proves the `FOR UPDATE` lock with its `citext` cast runs on Postgres 18 → AC-18, AC-20

### Sign in paths (AC-20), each run through `server/db/users.js`

- [ ] Typed email plus WhatsApp P on a new email → `created: true`, `email_verified_at` empty; WhatsApp P alone and Google afterwards reach the same user id, the same `candidateProfileId` and the same `listOwn` applications, on a `google` and a `phone` session alike → AC-20 (a, b, c)
- [ ] Google on an unverified row holding P, with no `phoneOnFile` → 409 `{"error":"confirm_phone","phoneHint":"…<last 4 of P>"}`, the row and the log unchanged → AC-20 (a)
- [ ] Same with `phoneOnFile.confirm` and a different number → 422 `invalid` `phone`, nothing written; with P and `msg91Verified: true` → `claimed: true`, phone kept, `email_verified_at` and `sessions_revoked_at` set, `revokedAt` equals `sessions_revoked_at` in epoch ms → AC-20 (a, d)
- [ ] Google with `phoneOnFile: { remove: true }` on a legacy row a stranger bound → phone null, the stranger's older session resolves as the guest, WhatsApp with the removed number answers 404 `no_account`, the log names `phone` with no values → AC-20 (a, d), call 21
- [ ] Google with `email_verified` false → 422 `email_not_verified`; a second `google_sub` for the email → 409 `conflict`; both write nothing → AC-20 (a), AC-3
- [ ] Typed email with a different phone → 409 `phone_mismatch`; on a Google verified account with no phone → 409 `google_sign_in_required`; with a phone another account holds → 409 `conflict`; each writes nothing and leaves `last_sign_in_at` alone → AC-20 (c), AC-3
- [ ] WhatsApp with an unknown number → 404 `no_account`; `msg91Verified: msg91NumberMatches('919111111111', P)` (a different verified number) → 422 `phone_not_verified` → AC-20 (b)
- [ ] `removePhone` signed in → phone null, `sessions_revoked_at` set, older sessions become guests; as a guest → 403 `forbidden` → call 21
- [ ] A person with `erasure_requested_at` set signs in by WhatsApp and the request stays → "Sign in paths"

### Value sourcing (sign in rows)

- [ ] "Sign in: email_verified_at": set only by `signInWithGoogle` (a claim or a new email); a typed sign in never sets it, and a Sera Google session never sets it either (it only proves the email for AC-4 (c)) → AC-17
- [ ] "Sign in: Which account": Google by email (or `google_sub`), WhatsApp alone by `phone`, typed email by `email` then its `phone` compared with the OTP number → AC-20
- [ ] "Google sign in: Confirm step needed": only when `email_verified_at` is empty and `phone` is set; the hint is the last 4 digits → AC-20 (a)
- [ ] "Typed sign in, account has no phone": empty `email_verified_at` binds the number (legacy row), set refuses with `google_sign_in_required` → AC-20 (c)
- [ ] "Any request: Session still valid": `resolveViewer` with no `issuedAt`, or a non number → guest; `issuedAt = revokedAt` → the user; `revokedAt - 1` → guest → AC-20 (d)
- [ ] "Owner actions: Google session": the owner on a `phone` session → `isAdmin` true, `isOwner` false, `grantAdmin` 403; on a `google` session → owner, grant succeeds → AC-17
- [ ] "Legacy exemption, Sera report: Email proven": a legacy typed user with only typed Sera sessions (even with the same phone) → `age_rule` and no report session; with a Google Sera session listed after a typed one → a profile and that session; a Sera read error → not proven, the log line names only the error code; several Google sessions with a report → the one the reservation names, else none → AC-4 (c), AC-17

### Coverage

- AC-1 … the column query and the migration check · AC-3 … the conflict refusals · AC-4 … the Sera proof steps · AC-17 … the owner session steps · AC-18 … npm test and the server check · AC-20 … every "Sign in paths" step

### Evidence

- 2026-11-29, by `/develop`: `npm test` 410 tests, 409 pass, 0 fail, 1 skip (Windows only SIGTERM). Deploy applied `20261129120000_sign_in_linking` with `prisma migrate deploy`; health `{"ok":true,"db":"up"}`; every live endpoint check passed. On the server `sessions_revoked_at` is live (`timestamp with time zone`, nullable) and all three migrations are finished. The server check gave the four `PASS` lines (AC-5 rows 1, AC-10 stale 1, AC-11 open under suspended 0, AC-8) and dropped its schema.
