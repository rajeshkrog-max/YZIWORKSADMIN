# Review, feat/sera-vapi-squad (feature 14, marketplace data model, spec 0006 slice 1), 2026-11-29

**Reviewed by**: Sonnet 5.5 (author model not stated)
**Scope**: about 55 files (schema, 1 migration, 7 pure modules, 16 database modules, 3 scripts, 2 ops files, 12 test files), uncommitted, narrowed to feature 14 only
**Verdict**: Changes requested

## Summary
Slice 1 builds the whole core thread: tables, checks, append only log, transition maps, projections, repositories, the legacy Sera snapshot and a real server concurrency check. The work is careful and follows the spec closely, and the test suite is strong (406 tests, 405 pass, 1 old Windows skip, lint clean). There are no blockers because no route calls this code yet. Two majors need fixing before feature 15 builds on it: a typed email can still land in a verified admin's account, and `getProfile` lets any approved employer read any shared candidate. Several minors are about what employers can learn or edit.

## Blockers
None.

## Major
### 🟠 A typed email signs in as the verified owner or admin, `server/db/users.js:70`
**Problem**: `upsertOnSignIn` with `emailVerified: false` and an email that already belongs to a verified user finds that row and returns it (only `last_sign_in_at` changes). `resolveViewer` then works out admin and owner from the stored `email_verified_at`, not from how this person signed in. I reproduced it in the test database: a typed `boss@x.com` returned the same user id as the Google verified owner, and `resolveViewer` gave `isOwner: true`. The same path hands any candidate account (résumé, phone, birth date) to whoever types the email.
**Why it matters**: AC-17 and the spec's security model say a typed email can never become an admin. That only holds for emails nobody has verified yet. Feature 15 will issue a session from the returned user id, so this becomes an account takeover the day routes ship. The tests only cover a never verified email (marketplaceModel.test.js:538), so nothing catches it.
**Suggested fix**: In `upsertOnSignIn`, when `emailVerified` is false and the existing row has `email_verified_at` or `google_sub` set, refuse (409 conflict, or a named error such as `use_google`) and write nothing. Add a test for exactly this case, including an owner email. Also say in the spec that feature 15 must never trust a typed email for a verified account.

### 🟠 `getProfile` in `employer_application` mode shows any shared candidate to any approved employer, `server/db/profiles.js:47` and `netlify/lib/marketplace/projections.js:290`
**Problem**: `projectProfile(..., 'employer_application')` only checks that the viewer is a member of some approved employer and that the candidate is matchable with the employer sharing consent. It never checks that this candidate has an application on one of the viewer's opportunities that YZI submitted. `getProfile` takes the mode from its caller. So `getProfile(prisma, employerViewer, anyProfileId, 'employer_application')` returns name, headline, about, portfolio link, city, tags and Sera report availability. Profile ids are handed to employers by the browse view, so they are known.
**Why it matters**: AC-12 limits an employer to its own submitted applications; browsing is only skills, experience, availability and city. This is a deny by default gap in the one place the spec says access lives. It is also untested (no test calls `getProfile` with that mode).
**Suggested fix**: Make the employer modes need proof of relation. Either drop `employer_application` from `getProfile` (applications already carry the candidate through `projectApplication`), or pass the application and check it belongs to the viewer's employer and has `submitted_to_employer_at`. Add a test: employer A cannot read a candidate who only applied to employer B.

## Minor
### 🟡 The employer sees the candidate's free text note, `netlify/lib/marketplace/projections.js:323`
`APP_EMPLOYER_FIELDS` includes `note`. A candidate can type a phone number or email into it, which defeats "YZI handles contact" (spec call 12). The same applies to `headline` and `about`, but those are the profile itself. Decide on purpose: either hold `note` back from employers, or tell candidates it is shared. The projection test (projections.test.js:180) has a note in the fixture and never asserts either way.

### 🟡 `requestIntro` answers 409 when a hidden application exists, `server/db/applications.js:183`
An employer can try each browsable candidate against its own opportunity. A 409 tells it "this person already applied, or YZI suggested them" before YZI forwarded anything. Return the same success shape (or a neutral accepted answer) when a row exists that the employer may not see. Also `requestIntro` returns the raw created row with no relations (line 179), so `projectApplication` on it gives null for an employer.

### 🟡 Repositories hand back raw rows, not projections, `server/db/applications.js:97,115,179` and `server/db/status.js:113`
The spec table says the outputs are projections. `apply`, `suggest`, `changeStatus` and `createOpportunity` return rows with their relations. A candidate who withdraws gets the opportunity's employer row (GSTIN, website, contact) in the raw result. Safe only if every route remembers to project. Return projections, or export one wrapper per repository that does it, so a route cannot forget.

### 🟡 Suspension cascade can fail on an unrelated edit, `server/db/status.js:122-131`
`pauseOpenOpportunities` reads the open opportunities, then updates each with its version. If an admin edits or closes one of them in between, `updateVersioned` throws `stale_version` and the whole suspension fails with a confusing 409 about the employer. Suspension is a safety action. Lock the rows in the same query (`FOR UPDATE`) or update without the version precondition inside the employer row lock, still adding 1 to the version.

### 🟡 Employer owners can change name and GSTIN after approval, `server/db/employers.js:14,81`
`MEMBER_FIELDS` contains `name` and `gstin`. After an admin verified the business, the owner member can swap both with no re approval. Make those two admin only, or move the employer back to `pending` when they change. Related: `maskText` uses the current name only (`netlify/lib/marketplace/maskedLabel.js:18`), so after a rename the old name inside stored titles and descriptions shows unmasked to guests.

### 🟡 Masking only matches the exact full name, `netlify/lib/marketplace/maskedLabel.js:18-25`
"Acme Logistics Pvt Ltd" in the name field does not mask "Acme Logistics" in the text, nor the website or domain. A very short name (for example "Go") rewrites many ordinary words. This is a known tradeoff in the comment, but add a few forms (name without legal suffix, website host) and a minimum length rule, or tell admins to check the preview for hidden employers.

### 🟡 `projectAssessment(..., 'score')` has no viewer check, `netlify/lib/marketplace/projections.js:394`
Any viewer, a guest included, gets the score if the caller passes a scored row. Slice 3 lands it, but the rule is "deny by default". Require an approved employer member (and let the caller prove the relation), or leave the mode out until slice 3.

### 🟡 `jdFileId` is not checked, `server/db/opportunities.js:18`
An employer member can set any file id, including a résumé row, as the job description file. Ids are not guessable, so exposure is low, but check `kind = jd` and the uploader (or the employer's members) the same way tags are checked.

### 🟡 Integer overflow becomes a 500, `server/db/opportunities.js:33` and `server/db/errors.js:58`
`pay_min_paise`, `openings`, `duration_value` and similar are checked as whole numbers but not for range. A value above the column size gives Postgres `22003`, which `toHttpError` does not map, so the route answers 500. Add range checks (and map `22003` to 422 invalid).

### 🟡 An admin override can skip the "no active engagement" guard, `netlify/lib/marketplace/transitions.js:151-161`
When a guard fails (`selected` to `withdrawn` while an engagement exists), the code falls through to the override branch, which allows it with a reason. The spec names only two moves that no override may skip, and the engagement table is slice 4, so nothing breaks now. Decide in slice 4 whether this is a third safety rule, and add the test then.

## Nits
- ⚪ `server/db/users.js:76-77`, every sign in writes a log row for `last_sign_in_at` (and one a day for `last_active_at`). It is spec compliant, but the log is append only and never pruned; consider leaving those two columns out of the log.
- ⚪ `server/db/errors.js:59`, a not null violation (`23502`) answers 422 invalid. That is usually a server bug, better as 500 so it is seen.
- ⚪ `server/db/admins.js:37`, two parallel revokes both succeed and write two `revoked` rows; add `revokedAt: null` to the update filter.
- ⚪ `ops/postgres/model-server-check.sh:32`, `/tmp/model-server-check.run.mjs` is left behind after the run.
- ⚪ `server/db/applications.js:56`, `apply` does not require a `profile_processing` consent; fine for slice 1, but feature 21 must decide where consent is asked.

## Judgement on the author's calls
- **a. linkedinUrl and expectedPayPaise held back from employers**: Agree to start closed (opening later is additive, closing later is not). It is inconsistent that `portfolioUrl`, `headline`, `about` and the application `note` stay open, since they can carry contact details too. Record it as an owner decision.
- **b. maskText over every free text field, slug made again from the masked title**: Agree. The stored slug would otherwise carry the name. See the masking minors for the gaps.
- **c. hidden `withdrawn` reopens like hidden `rejected`**: Agree. Any other answer would reveal that a hidden row exists, which breaks the "no error, hidden row acts like no row" rule. Add the word `withdrawn` to AC-5 and add a test (only hidden `rejected` is tested today).
- **d. age rule rechecked on every apply**: Agree. It is cheap, and it matters when a guardian consent is withdrawn after the profile was made. It reveals nothing about hidden rows.
- **e. employer members edit only while `submitted`**: Agree for the pilot, since YZI owns the public text after that. Say so in the spec; employers will need a way to ask for a fix on an open ad.
- **f. erasure request hides the person's own profile and applications**: Agree, it is the literal reading of AC-14 ("every non admin projection"). `projectUser` still shows the person their own account and request time, which is right.
- **g. extra checks (pay_max >= 0, expected_pay >= 0, ref >= 1001)**: Agree. They are harmless and NULL passes. `ref >= 1001` repeats the sequence MINVALUE; it only blocks a manual insert below 1001.

## The `pg` DeprecationWarning
It is Prisma internals, not this code. No repository code issues overlapping queries on one transaction client (the only `Promise.all` in `server/db` is the module load in `client.js`). I reproduced it with no repository code at all: inside `prisma.$transaction`, one `user.findUnique` with three sibling includes (`consents`, `guardianConsents`, `candidateProfile`) triggers it, while one or two includes do not. `--trace-deprecation` shows the stack is `interpretNode` into `PgTransaction.queryRaw` in `@prisma/adapter-pg`: Prisma's query interpreter loads sibling relations in parallel on the one transaction connection, and pg queues them. It is harmless on pg 8 (results and the transaction stay correct). It would break on pg 9, which the pin `^8.23.1` does not allow. Write it in `verify.md`, keep `pg` below 9, and recheck after Prisma adapter updates. `apply` (line 60) uses that exact include shape.

## Strengths
- The spec is followed line by line: constraints named after their rule, an unconditional REVOKE, row lock plus cascade for AC-11, and a real Postgres 18 run of the races in a throwaway schema with a hard guard against touching live tables.
- Projections are explicit field lists, so a new column is invisible until someone adds it on purpose; the log names personal fields without values and rolls back when its write fails.
- Test harness runs as `yzi_app` on PGlite like production, and the suite covers the spec's scenarios, leaks, races and error mapping well.

## Test coverage
Strong: transitions, age, slug, masking, projections, errors, log, shared helpers, every AC with a database test, the legacy script (counts only, no email printed) and the ops script guards. Gaps that matter: a typed sign in onto a verified (admin) email; `getProfile` with employer modes and no relation; a hidden `withdrawn` row reopened by apply; an employer's view of `note`; integer range errors; the suspension cascade against a concurrent edit. PGlite runs on one connection, so concurrency is proven only by `model-server-check.mjs`, which passed on the server on 29 Nov per verify.md.
