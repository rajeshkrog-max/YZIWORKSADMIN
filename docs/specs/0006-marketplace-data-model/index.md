# 0006. Marketplace data model

**Date**: 2026-11-29 (cross checked and revised the same day; one account per email across Google, WhatsApp and typed email sign in, call 21 and AC-20, added the same day)
**Status**: In Progress

> Amended by [0007](../0007-hr-jobs-visibility/index.md) for jobs (masking, public rule, `not_open` code, HR role); see its *Changes to spec 0006*.

## Summary

This spec fixes the records the work marketplace keeps and how they link: people, admins, consents, the shared tag list, candidate profiles, employers, opportunities, applications, engagements, assessments, files, one activity log and internal notes. The whole target is designed now, so features 15 to 38 never need a breaking change, but each table is created only when the first feature that uses it is built. Every change and every view of private data is written to an append only log (rows are added, never changed), who may see what is decided in one place in code, admin rights need a verified email, every way in (Google, or a WhatsApp number with or without a typed email) reaches the same one account per email with the same things, and people under 18 need a parent's verified consent. It builds on spec 0005 (PostgreSQL 18 through Prisma 7) and leaves the Sera Interview store untouched.

## Requirements

**User stories**:
- As the YZI engineering owner, I want one agreed model for every marketplace record, so features 15 to 38 add tables and columns but never rename, drop or reshape one.
- As a YZI admin, I want every change to keep who, when, from what and why, so I can trace an engagement from application to paid and settle disputes.
- As a candidate, I want my contact details, résumé and assessment answers kept from employers, internal shortlists kept from blocking me, and my data erased when I ask.
- As the business, I want people under 18 to join only with a parent's verified consent, while people who already used the Sera Interview keep working.

**Acceptance criteria**:
- **AC-1**: `prisma/schema.prisma` holds every table, column, enum and constraint in *Data model sketch* that its slice has reached, following the table rules of spec 0005. Every migration is additive (it never drops, renames or narrows an existing column or enum value), applies cleanly to a fresh PGlite in `npm test` as role `yzi_owner`, and applies with `prisma migrate deploy` on the Postgres 18 server.
- **AC-2**: After the first migration, `tags` holds exactly ten active `engagement_type` rows with the slugs, labels and sort order in *Data model sketch*, and running any seed SQL a second time inserts nothing.
- **AC-3**: No two users share an email that differs only in letter case, a phone, or a `google_sub`, and a phone is stored only after its WhatsApp OTP was verified on the server. A write that would break one answers `409 {"error":"conflict"}` with no row written and no account merged.
- **AC-4**: A candidate profile (including the minimal one made at a first application) is saved only when (a) the user's `birth_date` gives an age of 18 or more on today's date in India time, or (b) the user is under 18 and has an active guardian consent whose `otp_verified_at` is set, or (c) `birth_date` is empty, `legacy_sera_user` is true, and the email is proven: `email_verified_at` is set, or a Sera session for that email was signed in with Google (its `emailVerified` is true; call 21). Otherwise the save answers `422 {"error":"age_rule"}` and nothing is written.
- **AC-5**: Each (opportunity, candidate profile) pair has at most one application, whatever its origin. A candidate applying where a row exists that they cannot see turns that row into their application (sets `candidate_applied_at`; a hidden `rejected` row reopens as `applied`), logged, with no error. Applying again to a row they can see answers `409 {"error":"conflict","applicationId":…}`; applying to their own `rejected` or `withdrawn` row answers `409 {"error":"not_eligible"}` with no id. Applying after `apply_by` (end of that day, India time) or to an opportunity that is not `open` answers `422 {"error":"not_open"}`.
- **AC-6**: An engagement is created only from an application in status `selected`, and each application has at most one engagement that is not `cancelled`.
- **AC-7**: Every create writes one `activity_log` row (`action created`, no field). Every update writes one row per changed column, in the same transaction; personal fields are named with no old or new value. If the log write fails, the change is rolled back.
- **AC-8**: The `yzi_app` role can insert and select `activity_log` and `notes`, and any `UPDATE`, `DELETE` or `TRUNCATE` it attempts on them fails with a permission error. Its only way to change them is the `erase_subject_text` function (AC-14).
- **AC-9**: A status move not allowed by that entity's transition map for that actor and context answers `422 {"error":"invalid_transition"}` (or `reason_required`) and changes nothing. An admin may force a move the map refuses, with a non empty reason, logged as `status_overridden`; an override never skips a safety rule (an employer must be `approved` for its opportunity to move to `open`; an engagement needs a `selected` application).
- **AC-10**: Updates to `employers`, `opportunities`, `applications`, `engagements` and `candidate_profiles` carry the version the editor last read. A stale version answers `409 {"error":"stale_version"}` and changes nothing; every successful update, including a system cascade, adds 1 to the version.
- **AC-11**: When an employer moves to `suspended` or `rejected`, each of its `open` opportunities moves to `paused` with reason `employer_suspended` in the same transaction, each move logged and versioned. A move to `open` that races the suspension cannot commit (row lock on the employer). Moving the employer back to `approved` reopens nothing.
- **AC-12**: Reads go through viewer aware projections, deny by default; a row the viewer may not see answers 404. Guests and candidates never receive `employer_id`, or the name, website, GSTIN or contact details of an employer with `show_name` false (they get the masked label, and that employer's name is replaced in the title and description). An employer receives an application only for its own opportunity, only when `submitted_to_employer_at` is set and the candidate is *matchable* with an active `share_with_employers` consent; it never receives the candidate's email, phone, birth date, résumé, assessment answers or tips (score only), and it sees engagements only on the same consent rule. Employer browsing (feature 33) shows only skills, experience, availability and city of matchable candidates with `share_with_employers`. A candidate sees their own applications when origin is `applied`, `candidate_applied_at` is set, or `submitted_to_employer_at` is set. *Matchable* means: an active `profile_processing` consent, no erasure request, and the AC-4 age rule still met today.
- **AC-13**: Each (user, purpose) has at most one active consent (withdrawn time empty), and each user at most one active guardian consent. Withdrawing sets `withdrawn_at`; granting again adds a new row, so the full trail stays.
- **AC-14**: An erasure request sets `erasure_requested_at` and hides the person from every non admin projection at once. Anonymising runs only when none of their engagements is `assigned`, `accepted` or `in_progress` and none has payment status `due` or `disputed`. It deletes the person's own `resume` files from R2 first, then in one transaction blanks every personal field in *Key invariants*, nulls the free text reasons on their rows, redacts `notes.body` and `activity_log.reason` about them through `erase_subject_text`, withdraws their consents, and sets `erased_at`. Every id and log row stays. Blocked requests are listed for admins.
- **AC-15**: An admin opening a résumé, a candidate's contact details or assessment answers writes one `activity_log` row with action `viewed`; if that write fails, nothing is shown.
- **AC-16**: Each opportunity gets a `ref` number, unique, starting at 1001 and never reused. Changing the title changes the slug but never the ref.
- **AC-17**: Admin rights belong to users whose `email_verified_at` is set and whose email is in `MARKETPLACE_OWNER_EMAILS` (owners) or who have an active `admin_grants` row. Only owners may grant or revoke; an owner can never be revoked; each user has at most one active grant; each grant and revoke is logged. A Sera report shows on a profile only when the email is proven (as in AC-4 (c)). Rights and features come from the account, never from which way its session signed in (AC-20), with one exception: owner actions (grant and revoke) need a session signed in with Google, so an owner signed in another way acts as an admin.
- **AC-18**: Every acceptance criterion has an offline test in `npm test` (PGlite). AC-8 and the concurrency parts of AC-5, AC-10 and AC-11 have also passed once against the real server, because PGlite tests run on one connection.
- **AC-19**: A person has at most one `started` assessment attempt per kind; a `started` attempt older than 10 minutes is marked `failed` before a new one starts; the attempt limit counts `scored` attempts only, inside the same transaction as the insert.
- **AC-20**: One email is one account, whichever way the person signs in, and every way in gives that account the same things. Every sign in is proven on the server: Google proves the email (Google's `email_verified` false answers `422 {"error":"email_not_verified"}`); a WhatsApp OTP proves the phone only when MSG91 says the token is valid and the number it verified equals the number given (`msg91NumberMatches`, as in Sera's phone login). (a) **Google** creates the account or signs in to the one with that email. If that account's email was never verified and it holds a phone, the sign in must also confirm that phone with a WhatsApp OTP or remove it; until then it answers `409 {"error":"confirm_phone","phoneHint":"…3210"}` and writes nothing. (b) **WhatsApp number alone** signs in to the account that holds that phone; with no such account it answers `404 {"error":"no_account"}` (the screen then asks for an email). (c) **Typed email plus WhatsApp OTP** signs in when the account with that email holds that phone, and creates the account with both when the email is new. It answers `409 {"error":"phone_mismatch"}` when the account holds a different phone. When the account holds no phone, it stores the number if the email was never verified, but answers `409 {"error":"google_sign_in_required"}` if Google verified it. A phone held by another account answers `409 {"error":"conflict"}` (AC-3). Any refusal writes nothing. (d) A Google sign in that verifies an account for the first time (with or without a phone on file), and a phone removal, set `sessions_revoked_at`; a session whose `issuedAt` (epoch milliseconds) is strictly earlier resolves as a guest, while the session that same request issues (stamped no earlier than `sessions_revoked_at`) resolves as the user.

## Decision

**Chosen option**: one normalised relational model, designed whole and created in slices: one shared tag table, one application per candidate and opportunity with an origin, a separate engagement per placement, an append only activity log, a consent trail, and access decided per row by viewer aware projections in code (reasoning: [rationale.md](rationale.md)).

**Implementation skills**: `prisma-client-api` (`prisma/skills`, `.claude/skills/prisma-client-api/`) · `prisma-cli` (`prisma/skills`, `.claude/skills/prisma-cli/`) · `postgis` (`postgis/postgis`, `.claude/skills/postgis/`, slice 5 only)

### Calls made in this spec (recommended, runner up in brackets)

1. **Enums are Prisma native enums**, mapped to snake_case Postgres types. Adding a value is an additive `ALTER TYPE ... ADD VALUE`, which is allowed inside Prisma's migration transaction, but the new value cannot be used until it commits: add it in one migration and use it in a later one. (Text plus `CHECK`: easier to change, weaker types in code.)
2. **Checks and partial unique indexes are hand written SQL** in the migration (each migration is hand edited anyway), with a comment naming the constraint. Prisma's `partialIndexes` preview is not used. A plain unique covers "unique where set", since Postgres treats empty values as distinct. Rules across tables (a tag's kind, a tag being active) are checked in the repositories. (The preview: less SQL, but one more moving part.)
3. **The opportunity `ref` is an `Int @default(autoincrement())`** whose sequence the first migration restarts at 1001. Gaps after a failed insert are fine. (A counter table.)
4. **The public address is `/work/<ref>-<slug>`.** The slug comes from the title and city and is stored; lookups use `ref` only, and a wrong slug is redirected by feature 20. A title with no ASCII words gives the slug `work`.
5. **Polymorphic links** (`activity_log`, `notes`) use an `entity_type` enum plus `entity_id`, with no foreign key, indexed on (entity_type, entity_id, created_at).
6. **The log holds every changed column, but never a personal value.** Personal fields are named without values, so erasure only has to redact free text.
7. **Existing Sera users are a one time snapshot.** Sera sessions carry no creation time, so "existing as of now" cannot be told apart later. At the marketplace launch deploy, `scripts/mark-legacy-sera-users.mjs` reads every Sera session (`listSessions`, read only). For each distinct email (lower case, trimmed) it inserts a `users` row with the email, the first name and `legacy_sera_user` true, using `ON CONFLICT DO NOTHING`. `email_verified_at` stays empty, so the exemption works once that person signs in with Google here, or has a Sera session for that email signed in with Google (call 21). Phones are not copied.
8. **Age is computed in India time** (`Asia/Kolkata`) by comparing (year, month, day). Someone born on 29 February turns 18 on 1 March in a year that is not a leap year.
9. **Phones are stored as `+91` plus 10 digits, and only after the server checked the OTP.** There is no unverified phone column and no account merging in the pilot.
10. **Geography columns wait for slice 5.** PGlite has no PostGIS today, so the nullable `location geography(Point,4326)` columns land with the first feature that searches by distance. Search (`tsvector`) and vector columns likewise come with features 18 and 35.
11. **The version check** uses `updateMany({ where: { id, version }, data: { ..., version: { increment: 1 } } })`; a count of 0 means stale, and the row is then read again inside the transaction to return it.
12. **Employers act on applications only through YZI in the pilot.** The maps give employers no application moves after creation; admins record what the employer decides.
13. **Starter tags.** Engagement types are seeded by the first migration. Cities, languages, industries and reviewed skills come from `prisma/seed/tags.json`, applied by a data migration in slice 2. Seeds are SQL with `gen_random_uuid()`, `now()` and `ON CONFLICT (kind, slug) DO NOTHING`.
14. **Erasure runs** at request time when nothing blocks it; otherwise a sweep inside the backend every 6 hours, and right after an engagement or payment status changes, under `pg_try_advisory_lock`, rechecking the blockers inside its transaction. On a database outage it skips quietly and never touches Sera.
15. **Mapping to Google's job fields** lives in `netlify/lib/marketplace/employmentType.js`: `full_time` to `FULL_TIME`, `part_time` and `shift` to `PART_TIME`, `internship` to `INTERN`, `freelance`, `contract`, `project` and `task` to `CONTRACTOR`, `temporary` to `TEMPORARY`, `hyperlocal` to `OTHER`. Pay units `hour`, `day`, `week`, `month`, `year` map to Google's `unitText`; `project`, `task` and `shift` omit the salary unit.
16. **A verified email is a separate fact.** `email_verified_at` is set only by a Google sign in (Google's own `email_verified`) for now; email codes, planned later, will set it too. Admin rights require it. The legacy exemption and the Sera report link take it, or a Sera session of that email signed in with Google (call 21).
17. **Employer intro requests need an opportunity.** An employer asks for an intro against one of its own opportunities (origin `employer_requested`); there is no free floating intro.
18. **Erasure of Sera data is out of this spec.** Sera's store is a separate live product; deleting a person's Sera sessions on erasure needs the owner's OK and is a follow up for feature 21.
19. **One narrow database function redacts log text.** `erase_subject_text(uuid[])` is `SECURITY DEFINER` (it runs with its owner's rights), owned by `yzi_owner`, with a fixed `search_path`. It sets `activity_log.reason` to null and `notes.body` to `[erased]` for the given entity ids, and nothing else. `yzi_app` may only execute it.
20. **Races are closed by row locks.** A move to `open` reads the employer with `SELECT ... FOR SHARE`; the suspension cascade updates the employer row first, so the two cannot both commit.
21. **One account per email, linked the way Clerk links accounts** (AC-20). One person, one `users` row, several proven ways in: a Google account (`google_sub`, which proves the email) and a WhatsApp number (`phone`, proven by OTP). Signing in by any of them reaches the same row, and the account's rights and features never depend on which one was used. As in Clerk, linking assumes one owner per email, and an email nobody has proven cannot be trusted to link on its own. So:
    - A typed email is a claim, and the WhatsApp OTP is the proof (Sera's own rule): a typed email reaches an existing account only together with that account's phone.
    - A phone is bound to an account only by its owner. That happens at first sign in (a new email, or an unverified email with no phone yet), when signed in (`setVerifiedPhone`), or when confirmed at a Google claim. A stranger can never bind a phone to an account Google verified.
    - Google wins the email, but the phone must be confirmed. When Google first verifies an account that holds a phone, the person either confirms that number with an OTP (same person, nothing changes) or removes it (a number they lost, or one a stranger bound). Either way they keep the account and everything in it, and `sessions_revoked_at` signs out every older session, so whoever held the removed number loses access at once.
    - Each sign in locks the row it found (`SELECT ... FOR UPDATE` on `users`, by email, phone or `google_sub`) and then decides once, as call 20 does. A unique violation on create (two first sign ins at once) answers 409 `conflict`, and trying again meets the rules above. What each path writes is in *Sign in paths*.
    - A WhatsApp OTP counts only when the number MSG91 verified equals the number given (Sera's phone login rule, `msg91NumberMatches`); feature 15 passes `msg91Verified: true` only then.
    - Every session carries `issuedAt` (epoch milliseconds) and `method` (`google` or `phone`). Rights never depend on `method`, with one exception: owner actions need a `google` session (a recycled or SIM swapped number must not reach grant and revoke). `resolveViewer` therefore sets `isOwner` only for a `google` session; an owner signed in by phone is an admin.
    - Proof from Sera is the Sera session's own `emailVerified` (true only for a Google sign in there), never a phone match: Sera's login does not tie its OTP to the typed number (Follow-up).
    - A legacy row has no phone, so a stranger who types a legacy email with their own number can bind it first. Accepted: that gives only the first name (no age exemption, no Sera report, since both need a proven email), and the real owner's first Google sign in removes the number and signs the stranger out.
    - When email codes arrive, a correct code will act like Google for the email (set `email_verified_at`), with no other change to this model.
    (Runner up: refuse typed sign in on Google verified accounts and end typed sessions there. Safe, but a typed user would lose access after one Google sign in, which you ruled out; rationale.md.)

## Rationale

Reasoning, options compared and references: see [rationale.md](rationale.md).

## Feature design

Every table also has `id uuid` (UUID v7, made by Prisma), `created_at timestamptz` and, where rows change, `updated_at timestamptz`, per spec 0005. "FK" means a foreign key (a column that must point at an existing row). `?` marks a nullable column; everything else is required. Checks are hand written SQL (call 2).

### Data model sketch

**Identity and access**

| Table | Columns | Keys and constraints |
|---|---|---|
| `users` | `email citext` (`@db.Citext`), `email_verified_at?`, `phone text?` (`+91` plus 10 digits, verified), `google_sub text?`, `name text` (default `''`), `birth_date date?`, `legacy_sera_user bool` (false), `last_sign_in_at?`, `last_active_at?` (at most once a day), `sessions_revoked_at?` (sessions issued before it are refused, call 21), `erasure_requested_at?`, `erased_at?` | unique `email`; unique `phone`; unique `google_sub`; phone matches `^\+91[0-9]{10}$` |
| `admin_grants` | `user_id` FK users, `granted_by_id` FK users, `granted_at`, `revoked_by_id?` FK users, `revoked_at?` | partial unique (`user_id`) where `revoked_at` is null |
| `consents` | `user_id` FK users, `purpose consent_purpose` (`profile_processing`, `share_with_employers`, `marketing`), `policy_version text`, `granted_at`, `withdrawn_at?` | partial unique (`user_id`, `purpose`) where `withdrawn_at` is null |
| `guardian_consents` | `user_id` FK users, `guardian_name text`, `relation guardian_relation` (`mother`, `father`, `legal_guardian`), `guardian_phone text`, `otp_verified_at?`, `policy_version text`, `granted_at`, `withdrawn_at?` | partial unique (`user_id`) where `withdrawn_at` is null; erasure sets the text fields to `''` |

**Shared tags and files**

| Table | Columns | Keys and constraints |
|---|---|---|
| `tags` | `kind tag_kind` (`engagement_type`, `skill`, `industry`, `city`, `language`), `slug text`, `label text`, `state text?` (cities), `active bool` (true), `sort_order int` (0); slice 5 adds `centre geography(Point,4326)?` | unique (`kind`, `slug`); never deleted, only deactivated; repositories refuse an inactive tag or a tag of the wrong kind |
| `files` | `bucket text`, `r2_key text`, `kind file_kind` (`resume`, `jd`, `employer_document`), `content_type text`, `size_bytes int`, `sha256 text`, `uploaded_by_id` FK users, `deleted_at?` | unique (`bucket`, `r2_key`); `size_bytes > 0` |

Engagement type seed (slug, label, sort order): `full_time` Full time 1 · `part_time` Part time 2 · `internship` Internship 3 · `freelance` Freelance 4 · `temporary` Temporary 5 · `contract` Contract 6 · `project` Project 7 · `task` Task 8 · `shift` Shift 9 · `hyperlocal` Hyperlocal 10.

**Candidates**

| Table | Columns | Keys and constraints |
|---|---|---|
| `candidate_profiles` | `user_id` FK users, `headline text?`, `about text?`, `city_tag_id?` FK tags, `work_mode work_mode?` (`on_site`, `remote`, `hybrid`, `any`), `years_experience smallint?`, `expected_pay_paise int?`, `expected_pay_unit pay_unit?`, `resume_file_id?` FK files, `availability availability_status` (`available_now`, `available_from`, `not_available`; default `available_now`), `available_from date?`, `hours_per_week smallint?`, `availability_updated_at` (default `now()`, set on any change to availability, `available_from` or `hours_per_week`), `notice_period_days smallint?`, `willing_to_relocate bool?`, `has_two_wheeler bool?`, `has_driving_licence bool?`, `linkedin_url text?`, `portfolio_url text?`, `show_sera_report bool` (false), `version int` (1); slice 5 adds `location geography(Point,4326)?` | unique `user_id` (1:1 users); `available_from` set exactly when `availability = available_from`; `years_experience` 0 to 60; `hours_per_week` 1 to 84; expected pay and unit both set or both empty |
| `profile_tags` | `profile_id` FK, `tag_id` FK tags | unique (`profile_id`, `tag_id`); skills, wanted engagement types, preferred cities, industries |
| `profile_experiences` | `profile_id` FK, `title text`, `organisation text`, `start_month date`, `end_month date?` (empty means current), `description text?` | `end_month >= start_month` |
| `profile_educations` | `profile_id` FK, `qualification text`, `institution text`, `field text?`, `start_year smallint?`, `end_year smallint?` | `end_year >= start_year` |
| `profile_certifications` | `profile_id` FK, `name text`, `issuer text?`, `issued_on date?`, `credential_url text?` | |
| `profile_languages` | `profile_id` FK, `tag_id` FK tags (kind `language`), `level language_level` (`basic`, `conversational`, `fluent`, `native`) | unique (`profile_id`, `tag_id`) |

**Employers and opportunities**

| Table | Columns | Keys and constraints |
|---|---|---|
| `employers` | `name text`, `masked_label text` (default made in code: "A <city> <industry> company", or "A company" when either is missing; admins may edit), `show_name bool` (false), `industry_tag_id?` FK tags, `city_tag_id?` FK tags, `size employer_size?` (`s1_10`, `s11_50`, `s51_200`, `s201_1000`, `s1000_plus`), `website text?`, `gstin text?` (trimmed, upper case), `registered_address text?`, `contact_name text?`, `contact_phone text?`, `approval_status employer_approval` (`pending`, `approved`, `rejected`, `suspended`; default `pending`), `approval_reason text?`, `approved_by_id?` FK users, `approved_at?`, `owner_admin_id?` FK users, `version int` (1) | unique `gstin`; GSTIN matches `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` |
| `employer_members` | `employer_id` FK, `user_id` FK users, `role member_role` (`owner`, `member`) | unique (`employer_id`, `user_id`) |
| `opportunities` | `ref int` (autoincrement from 1001), `slug text`, `employer_id` FK, `title text`, `description text`, `responsibilities text?`, `qualifications text?`, `experience_min_years smallint?`, `engagement_type_tag_id` FK tags (kind `engagement_type`), `city_tag_id?` FK tags, `work_mode work_mode`, `pay_min_paise int?`, `pay_max_paise int?`, `pay_unit pay_unit?` (`hour`, `day`, `week`, `month`, `year`, `project`, `task`, `shift`), `pay_disclosed bool` (true), `openings smallint` (1), `start_date date?`, `duration_value smallint?`, `duration_unit duration_unit?` (`day`, `week`, `month`, `year`), `apply_by date?`, `work_hours text?`, `perks text?`, `masked_label_override text?`, `status opportunity_status` (`submitted`, `draft`, `open`, `paused`, `filled`, `closed`, `rejected`), `status_reason text?`, `jd_file_id?` FK files, `created_by_id` FK users, `owner_admin_id?` FK users, `published_at?`, `closed_at?`, `version int` (1); slice 5 adds `location geography(Point,4326)?` | unique `ref`; `pay_min_paise >= 0`; `pay_max_paise >= pay_min_paise`; a pay amount needs a unit; `openings >= 1`; duration value and unit both set or both empty; `city_tag_id` required unless `work_mode = remote` |
| `opportunity_tags` | `opportunity_id` FK, `tag_id` FK tags | unique pair; skills and extra cities |

**Matching and fulfilment**

| Table | Columns | Keys and constraints |
|---|---|---|
| `applications` | `opportunity_id` FK, `candidate_profile_id` FK, `origin application_origin` (`applied`, `admin_suggested`, `employer_requested`), `status application_status` (`applied`, `shortlisted`, `submitted_to_employer`, `interviewing`, `selected`, `rejected`, `withdrawn`), `status_reason text?`, `candidate_applied_at?`, `submitted_to_employer_at?`, `interview_at timestamptz?`, `note text?` (candidate's note), `match_reason text?` (admin or ranking), `created_by_id` FK users, `owner_admin_id?` FK users, `version int` (1) | unique (`opportunity_id`, `candidate_profile_id`); `candidate_applied_at` set when origin is `applied` |
| `engagements` | `application_id` FK, `status engagement_status` (`assigned`, `accepted`, `in_progress`, `completed`, `cancelled`), `status_reason text?`, `payment_status payment_status` (`not_due`, `due`, `paid`, `waived`, `disputed`; default `not_due`), `agreed_pay_paise int?`, `agreed_pay_unit pay_unit?`, `start_date date?`, `end_date date?`, `owner_admin_id?` FK users, `version int` (1) | partial unique (`application_id`) where `status <> 'cancelled'`; `end_date >= start_date`; pay amount and unit both set or both empty |
| `assessment_attempts` | `user_id` FK users, `kind assessment_kind` (`candidate`, `employer`), `employer_id?` FK employers, `question_set_version text`, `questions jsonb`, `answers jsonb?`, `score smallint?`, `tips text?`, `status assessment_status` (`started`, `scored`, `failed`), `ai_model text?`, `scored_at?` | `employer_id` set exactly when `kind = employer`; `score` 0 to 100 and set exactly when `status = scored`; partial unique (`user_id`, `kind`) where `status = 'started'` |
| `activity_log` | `actor_id?` FK users (empty for system), `actor_kind actor_kind` (`user`, `admin`, `owner`, `system`), `entity_type entity_type`, `entity_id uuid`, `action text` (`created`, `updated`, `status_changed`, `status_overridden`, `viewed`, `granted`, `revoked`, `erased`), `field text?`, `old_value jsonb?`, `new_value jsonb?`, `reason text?`; no `updated_at` | index (`entity_type`, `entity_id`, `created_at`), index (`actor_id`, `created_at`); append only (AC-8) |
| `notes` | `entity_type entity_type`, `entity_id uuid`, `author_id` FK users, `body text`; no `updated_at` | index (`entity_type`, `entity_id`, `created_at`); append only; admin only |

`entity_type` values: `user`, `admin_grant`, `consent`, `guardian_consent`, `tag`, `file`, `candidate_profile`, `employer`, `employer_member`, `opportunity`, `application`, `engagement`, `assessment_attempt`.

Foreign keys use `ON DELETE RESTRICT`, except the profile child tables, which cascade from their profile. Every FK column has an index.

The Sera Interview link is not a table. A profile finds Sera reports with `findSessionByEmail(users.email)` (it reads every session file, so detail views only, never per list row), only when the email is proven (`email_verified_at` set, or a Sera session for that email has `emailVerified` true), and `show_sera_report` decides whether employers see it.

### State transitions

Each map is a pure module in `netlify/lib/marketplace/transitions.js`. "A" means admin or owner, "E" means a member of the owning employer, "C" means the candidate themself, "S" means the system. A move marked "reason" answers `reason_required` without one.

- **Employer approval**: created `pending` (E at sign up, or A). `pending` → `approved` (A) · `pending` → `rejected` (A, reason) · `approved` → `suspended` (A, reason) · `suspended` → `approved` (A) · `rejected` → `approved` (A). Entering `suspended` or `rejected` pauses open opportunities (AC-11).
- **Opportunity**: created `submitted` (E, only when its employer is `approved`) or `draft` (A). `submitted` → `draft` (A) · `submitted` → `rejected` (A, reason) · `draft` → `open` (A) · `draft` → `closed` (A) · `open` → `paused` (A, or S on suspension) · `open` → `filled` / `closed` (A) · `paused` → `open` (A) · `paused` → `filled` / `closed` (A) · `filled` → `open` (A) · `filled` → `closed` (A). `rejected` and `closed` are final. Every move to `open` requires the employer to be `approved`, even on override. Public means `open` and not past `apply_by` (end of that day, India time).
- **Application**: created `applied` (origin `applied`, by C, only on a public opportunity), or `shortlisted` (origin `admin_suggested` by A, or `employer_requested` by E of an approved employer against its own opportunity). `applied` → `shortlisted` / `rejected` (A) · `shortlisted` → `submitted_to_employer` / `rejected` (A) · `submitted_to_employer` → `interviewing` / `selected` / `rejected` (A) · `interviewing` → `selected` / `rejected` (A) · `applied`, `shortlisted`, `submitted_to_employer`, `interviewing` → `withdrawn` (C, or A with reason) · `selected` → `withdrawn` (C or A) only while no engagement other than `cancelled` exists. `rejected` and `withdrawn` are final. A candidate applying onto a hidden row: `shortlisted` stays `shortlisted`, a hidden `rejected` becomes `applied` (S on behalf of C, logged).
- **Engagement**: created `assigned` (A, only from a `selected` application, even on override). `assigned` → `accepted` (A) · `accepted` → `in_progress` (A) · `in_progress` → `completed` (A) · `assigned`, `accepted`, `in_progress` → `cancelled` (A, reason). `completed` and `cancelled` are final.
- **Payment status** (A only, separate from the engagement status): `not_due` → `due` / `waived` · `due` → `paid` / `disputed` / `waived` · `disputed` → `paid` / `due` / `waived` · `paid` → `disputed` (reason).
- **Assessment attempt** (S): `started` → `scored` / `failed`.
- **Admin override** (AC-9): A may force a move the map refuses, with a reason, logged as `status_overridden`. It never skips the two safety rules above.

**Side effects of a status change** (applied by `server/db/status.js`, the one place that changes a status):

| Move | Also sets |
|---|---|
| Any status change | `status_reason` (or `approval_reason`) to the given reason, or empty; `version + 1`; log rows |
| Opportunity to `open` | `published_at` if empty; `closed_at` empty |
| Opportunity to `filled` or `closed` | `closed_at` now |
| Application to `submitted_to_employer` | `submitted_to_employer_at` if empty |
| Application to `interviewing` | `interview_at` from the request (required) |
| Employer to `approved` | `approved_by_id`, `approved_at` now (earlier values stay in the log) |
| Engagement created | `agreed_pay_paise` and `agreed_pay_unit` from the opportunity's `pay_min_paise` and `pay_unit`, `start_date` from its `start_date`, all editable by A |
| Attempt to `scored` | `scored_at` now |

### Interface surface (modules this spec builds)

No HTTP endpoint belongs to this spec. Features 15 onward add routes to `MARKETPLACE_ROUTES` in `server/marketplace.js` and call these modules. Pure modules (no database) live in `netlify/lib/marketplace/`. Database modules live in `server/db/`, take a Prisma client or transaction first and a viewer second, and are the only code that writes marketplace rows. Every list function paginates (`cursor` is the last id, `limit` at most 50).

| Module · function | Inputs | Output | Who may call | Key errors |
|---|---|---|---|---|
| `transitions.js` · `checkCreate(entity, status, actorKind, context)`, `checkTransition(entity, from, to, actorKind, context)` | `context`: `{ employerApproval, hasActiveEngagement, reason, override }` | `{ ok: true }` or `{ ok: false, error }` | `status.js`, repositories | `invalid_transition`, `reason_required` |
| `age.js` · `meetsAgeRule({ birthDate, legacySeraUser, emailVerified, guardianVerified, today })` | dates as `YYYY-MM-DD` in India time | `{ ok }` or `{ ok: false, error: 'age_rule' }` | profiles, projections (*matchable*) | `age_rule` |
| `personalFields.js` · `PERSONAL_FIELDS` | none | per table list (*Key invariants*) | `activity.js`, erasure | none |
| `projections.js` · `projectOpportunity`, `projectEmployer`, `projectApplication`, `projectProfile(row, viewer, mode)` (`own`, `admin`, `employer_application`, `employer_browse`), `projectEngagement`, `projectAssessment`, `projectUser` (own), `projectFile` | a row with its relations, a viewer | an object with only allowed fields, or `null` (route answers 404) | every read route | none |
| `slug.js` · `opportunitySlug(title, cityLabel)` | strings | lower case ASCII words joined by `-`, at most 80 characters, `work` when empty | opportunities | none |
| `employmentType.js` · `toGoogleEmploymentType(slug)`, `toGoogleUnitText(payUnit)` | slug, unit | Google values (call 15), unit or `null` | feature 20 | unknown slug answers `OTHER` |
| `maskedLabel.js` · `defaultMaskedLabel(cityLabel, industryLabel)`, `maskText(text, employerName)` | strings | label; text with the name replaced by the label, ignoring case | employers, projections | none |
| `server/db/viewer.js` · `resolveViewer(prisma, { userId, issuedAt, method })` | signed in user id, the session's issue time (epoch milliseconds) and method from feature 15; a session with no `issuedAt`, or one strictly earlier than `sessions_revoked_at`, is a guest; `isOwner` needs `method = google` (AC-17, AC-20) | `{ userId, primaryKind, isOwner, isAdmin, emailVerified, employerIds, approvedEmployerIds, candidateProfileId }`; projections decide per row: admin first, then membership of that row's employer, then own row, then guest | every route | unknown user is a guest |
| `server/db/activity.js` · `diffFields(before, after)`, `logCreate`, `logChanges(tx, { actor, entityType, entityId, before, after, reason, action })`, `logView(tx, { actor, entityType, entityId, field })`, `listActivity(prisma, viewer, { entityType, entityId, cursor, limit })` | rows before and after | inserted rows; dates as ISO strings, paise as integers | repositories; list is admin only | rethrows so the change rolls back (AC-7) |
| `server/db/versioned.js` · `updateVersioned(tx, model, { id, version, data })` | id, the version read, new data | the updated row (read again) | repositories | `StaleVersionError` (409) |
| `server/db/status.js` · `changeStatus(prisma, viewer, { entity, id, version, to, reason, override, input })` | `input` carries `interview_at` | the updated row | repositories, routes | 404 not visible, 422 `invalid_transition` / `reason_required`, 409 `stale_version` |
| `server/db/users.js` · `signInWithGoogle(prisma, { email, emailVerified, googleSub, name, phoneOnFile })`, `signInWithPhone(prisma, { phone, msg91Verified })`, `signInWithTypedEmail(prisma, { email, name, phone, msg91Verified })`, `setVerifiedPhone(prisma, viewer, { phone, msg91Verified })`, `removePhone(prisma, viewer)`, `setBirthDate(prisma, viewer, date)` | values already checked on the server by feature 15. Google needs `emailVerified: true` and `googleSub`; `phoneOnFile` is `{ confirm: true, phone, msg91Verified: true }` or `{ remove: true }`, used only for the confirm step of AC-20 (a). The phone ways need `msg91Verified: true`. `upsertOnSignIn` is replaced by these three (call 21) | sign in: `{ user, created, claimed, revokedAt }` (`revokedAt` epoch milliseconds or null); others: the user row | feature 15 | 409 `conflict` / `confirm_phone` (body holds only `phoneHint`, the last 4 digits, computed in `users.js`) / `phone_mismatch` / `google_sign_in_required`, 404 `no_account`, 422 `email_not_verified` / `invalid` (including a phone failing `normaliseIndianPhone`) / `phone_not_verified` |
| `server/db/seraLink.js` · `emailProven(user, { listSessions })`, `latestGoogleSeraSession(email, { listSessions })` | a user row or email; Sera's read only session list | `true` when `email_verified_at` is set or any Sera session for that email (lower case, trimmed) has `emailVerified === true`; the report link uses the Google session that has a `report`, and when several do, the one the email's reservation names (`getReservation(email).sessionId`), since Sera sessions carry no time (call 7) | AC-4 (c), the Sera report link | none; a Sera read error counts as not proven and logs the code only |
| `server/db/profiles.js` · `ensureMinimalProfile(prisma, viewer)`, `saveProfile(prisma, viewer, { version, fields, tagIds })`, `setAvailability(prisma, viewer, { version, availability, availableFrom, hoursPerWeek })`, `getProfile(prisma, viewer, profileId, mode)` | as named | profile projection | C (own), A | 422 `age_rule`, 422 `invalid` (tag kind or inactive), 409 |
| `server/db/consents.js` · `grantConsent`, `withdrawConsent`, `grantGuardian(prisma, viewer, { name, relation, phone })`, `markGuardianVerified(prisma, viewer, { guardianConsentId, msg91Verified })` | as named | consent rows | C (own); verification only after the server MSG91 check | 409 |
| `server/db/tags.js` · `listTags(prisma, { kind })`, `assertTags(tx, tagIds, kind)`, `createTag`, `setTagActive` | kind, ids | tags | anyone reads; A writes | 422 `invalid` |
| `server/db/employers.js` · `createEmployer`, `updateEmployer({ version })`, `addMember`, `listEmployers` | as named | employer projection | E (sign up, own), A | 409, 422 |
| `server/db/opportunities.js` · `createOpportunity(prisma, viewer, data)`, `updateOpportunity({ version })`, `getByRef(prisma, viewer, ref)`, `listPublic(prisma, viewer, { cursor, limit })`, `listForAdmin`, `listForEmployer` | as named | opportunity projection | E creates `submitted`; A creates `draft` | 404, 409, 422 |
| `server/db/applications.js` · `apply(prisma, viewer, { opportunityId, note })`, `suggest(prisma, viewer, { opportunityId, candidateProfileId, matchReason })`, `requestIntro(prisma, viewer, { opportunityId, candidateProfileId })`, `listForOpportunity`, `listOwn` | as named | application projection | C applies; A suggests; E requests intro | 409 `conflict` / `not_eligible`, 422 `not_open` |
| `server/db/admins.js` · `grantAdmin`, `revokeAdmin`, `listAdmins` | owner viewer, target user id | grant rows | owners only | 403 `forbidden`, 409 `owner_cannot_be_revoked` |
| `server/db/erasure.js` · `requestErasure(prisma, viewer, userId)`, `runPendingErasures(prisma, { r2 })`, `listBlockedErasures(prisma, viewer)` | user id; an R2 client | counts; blocked list for admins | the person, A; the sweep | R2 failure leaves the person pending, logs code only |
| `server/db/assessments.js` (slice 3) · `startAttempt(prisma, viewer, { kind, employerId, questionSetVersion, questions, limit })`, `recordScore`, `recordFailure` | as named | attempt projection | C, E | 409 `attempt_in_progress`, 429 `attempt_limit` |
| `server/db/engagements.js` (slice 4) · `createFromApplication(prisma, viewer, { applicationId })`, `updateEngagement({ version })`, `setPaymentStatus` | as named | engagement projection | A | 422, 409 |
| `server/db/notes.js` (slice 4) · `addNote`, `listNotes` | entity type and id, body | notes | A only | 403 |
| `server/db/errors.js` · `toHttpError(err)` | a thrown error | `{ status, body }` | `server/marketplace.js` | Prisma `P2002` to 409 `conflict`; `P2003` and SQLSTATE `23514` to 422 `invalid`; `P2025` to 404; the AC-5 id is looked up after the transaction ends, only when the viewer may see it |

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Any write | Actor and actor kind | `resolveViewer` from the signed in user id (feature 15's session); `system` for the cascade, the sweep and the scorer |
| Admin check | Owner or admin | `email_verified_at` set, and the email in `MARKETPLACE_OWNER_EMAILS` (owner) or an active `admin_grants` row (admin) |
| Sign in | `email_verified_at` | Google's verified email check on the server (feature 15); never set from a typed email |
| Sign in | `phone` | the number MSG91 confirms on the server, stored as `+91` plus 10 digits |
| Sign in | Which account | Google: the row with that `email` (or that `google_sub`); WhatsApp alone: the row with that `phone`; typed email: the row with that `email`, then its `phone` compared with the OTP number |
| Google sign in | Confirm step needed | the row's `email_verified_at` empty and `phone` set; `phoneHint` is the last 4 digits of that `phone` |
| Typed sign in, account has no phone | Bind or refuse | the row's `email_verified_at`: empty binds the number, set refuses |
| Google claim, phone removal | `sessions_revoked_at` | now, in the same transaction |
| Any request | Session still valid | the session's `issuedAt` (epoch milliseconds, set by feature 15 to at least the `revokedAt` the sign in returned) against `users.sessions_revoked_at`, read fresh by `resolveViewer` |
| Owner actions | Google session | the session's `method`, set by feature 15 from the way it signed in |
| Legacy exemption, Sera report | Email proven | `emailProven`: `email_verified_at`, else any Sera session of that email with `emailVerified === true` |
| First application | Profile | `ensureMinimalProfile`; birth date asked at that moment unless the legacy exemption applies |
| Profile save, *matchable* | Age | `users.birth_date` against today's date in `Asia/Kolkata` (call 8) |
| Profile save, *matchable* | Guardian verified | the active `guardian_consents` row's `otp_verified_at`, set by `markGuardianVerified` after the server MSG91 check on the parent's phone (feature 21) |
| Profile save | Existing user | `users.legacy_sera_user` (launch snapshot, call 7) and `emailProven` (call 21) |
| Profile save | `availability_updated_at` | now, on create and on any change to availability, `available_from` or `hours_per_week` |
| Opportunity create | `ref` | the database sequence (call 3) |
| Opportunity create | `slug` | `opportunitySlug(title, city label)`, recomputed when the title or city changes |
| Opportunity create | First status | the creator: E gives `submitted`, A gives `draft` |
| Employer create | `masked_label` | `defaultMaskedLabel(city, industry)`, editable by A |
| Public opportunity | Employer shown | `show_name`: the name when true; otherwise `masked_label_override`, else `masked_label`, with `maskText` applied to the title and description |
| Public opportunity | Public or not | status `open`, and today (India time) not after `apply_by` |
| Application create | Origin, first status, `candidate_applied_at` | who creates it (*State transitions*); `candidate_applied_at` is now when C applies |
| Candidate read | Visible | origin `applied`, or `candidate_applied_at` set, or `submitted_to_employer_at` set |
| Employer read | Visible | `submitted_to_employer_at` set, candidate *matchable*, active `share_with_employers` consent |
| Employer read | Assessment score | latest `assessment_attempts` row with `kind = candidate`, `status = scored` |
| Employer read | Sera report | `show_sera_report`, then `emailProven`, then `findSessionByEmail` |
| Interview | `interview_at` | the admin's input to the `interviewing` move |
| Engagement create | Pay and dates | defaults from the opportunity (side effects table), then A edits |
| Engagement read | Opportunity, employer, candidate | derived through `application_id`, never copied |
| Cascade | Opportunities to pause | `opportunities` of this employer in status `open` |
| Version check | Version read | the `version` the client got with the row and sends back on save |
| Log | Changed fields | `diffFields(before, after)` over every column except `id`, `created_at`, `updated_at`, `version`; personal fields named without values |
| Erasure | Blocking engagements | the person's engagements in `assigned`, `accepted`, `in_progress`, or with payment `due` or `disputed` |
| Erasure | Subject ids | the user id, profile id, application, engagement, assessment and consent ids of the person |
| Erasure | Files to delete | `files` with `kind = resume` and `uploaded_by_id` the person, including old résumés |
| View audit | What was viewed | the route: `resume`, `contact` or `assessment_answers` as `field`, action `viewed` |
| Assessment start | Stale attempt | a `started` row older than 10 minutes, marked `failed` first |
| Assessment start | Attempts used | count of `scored` rows for (user, kind), in the same transaction; the limit itself is feature 28's decision |
| Tags | Engagement types | the first migration's seed; other starter tags from `prisma/seed/tags.json` |
| Files | Bucket | `bucket` column: `yzi-sera-storage` for résumés reused from Sera, the marketplace bucket chosen by feature 22 or 25 for new uploads |
| Retention (later) | Last activity | `users.last_active_at`, set by feature 15's session check at most once a day |

### Sign in paths (call 21)

Every successful path sets `last_sign_in_at` to now and `last_active_at` when it is not already today (India time), fills `name` only when it is empty (never overwrites), and logs as the user (`actor_kind user`): `logCreate` on create, otherwise `logChanges` over the changed columns (personal ones named without values). A refused path writes nothing.

| Path | When | Writes |
|---|---|---|
| Google, new email | no row with that email or `google_sub` | create with email, name, `google_sub`, `email_verified_at` now; `created` true |
| Google, verified row | row's `google_sub` equals the one given | sign in only |
| Google, claim | row's `email_verified_at` empty; no phone, or `phoneOnFile.confirm` with the same phone and a matching OTP | `google_sub`, `email_verified_at` now, `sessions_revoked_at` now; `claimed` true |
| Google, claim and remove | as above with `phoneOnFile.remove` | as above plus `phone` null |
| Google, refused | `email_verified` false (422 `email_not_verified`); a different `google_sub` on the row, or the sub on another row (409 `conflict`); unverified row with a phone and no `phoneOnFile` (409 `confirm_phone`); `confirm` with a different phone (422 `invalid`) | nothing |
| WhatsApp alone | row with that phone | sign in only; no row answers 404 `no_account` |
| Typed email, new | no row with that email; phone free | create with email, name, phone; `created` true |
| Typed email, match | row's phone equals the OTP number | sign in only |
| Typed email, bind | row has no phone and `email_verified_at` empty | `phone` |
| Typed email, refused | row's phone differs (409 `phone_mismatch`); row has no phone and is verified (409 `google_sign_in_required`); phone on another row (409 `conflict`) | nothing |
| `removePhone` | signed in user | `phone` null, `sessions_revoked_at` now; returns `revokedAt` so feature 15 reissues the caller's session |

A person with `erasure_requested_at` set may still sign in; signing in does not cancel the request. Erased rows never match, because their email and phone are rewritten.

### Key invariants

- Every create, update and status change writes `activity_log` in the same transaction (AC-7).
- Personal fields (named in the log without values, cleared on erasure): `users.email` (becomes `erased+<id>@invalid`), `email_verified_at`, `phone`, `google_sub`, `name` (becomes `Erased user`), `birth_date`; `candidate_profiles.headline`, `about`, `linkedin_url`, `portfolio_url`, `resume_file_id`, `location`; every profile child row (deleted); `guardian_consents.guardian_name`, `guardian_phone` (become `''`); `applications.note`, `match_reason`, `status_reason`; `engagements.status_reason`; `assessment_attempts.answers`, `tips` (score kept). Employer contact fields are business data and stay.
- Money is integer paise; no float anywhere (spec 0005 rule 3).
- `activity_log` and `notes` are never updated or deleted by the app; the only exception is `erase_subject_text` (call 19). The `REVOKE` is unconditional, so a missing role fails the migration loudly.
- An opportunity's employer is `approved` whenever the opportunity is `open` (checked under a row lock on every move to `open`, and kept by the cascade).
- Uniqueness is a database constraint, never a check before insert (spec 0005 rule 5).
- Business records (employers, opportunities, applications, engagements, assessments, consents) are never deleted by the app; they reach a final status. Only profile child rows and résumé files are deleted, by the person or by erasure.
- A row's version only goes up, by exactly 1 per successful update.
- A tag used on a row has the kind that column expects and is active when it is attached.

### Security model

- Deny by default: a route returns only what a projection allows for the viewer, decided per row (admin, then employer membership of that row, then own row, then guest); a row the viewer may not see answers 404, never 403, so its existence is not revealed.
- Guests: public opportunities with masking. Candidates: their own user, profile, consents, visible applications, engagements and assessments. Employer members: their employer, its opportunities in any status, applications and engagements on the AC-12 rule (no contact details, résumé, birth date, answers or tips), the browse view, and their own assessments. A `pending`, `rejected` or `suspended` employer sees only its own employer record. Admins: everything, with views of private data logged (AC-15). Owners: admins plus grant and revoke.
- Admin and owner rights need a verified email (AC-17), so a typed email can never become an admin.
- One account per email, reached by any proven way in, with the same rights whichever way was used (AC-20, call 21). A typed email alone proves nothing: it reaches an account only with that account's own WhatsApp number, and it can never bind a number to an account Google verified. A Google claim confirms or removes the phone on file and signs out older sessions, so a number a stranger bound stops working at once. An OTP counts only for the number MSG91 verified. Owner actions need a Google session, so a recycled or SIM swapped number cannot grant or revoke admin. Refusals name the reason so the screen can say what to do; that tells a stranger an email or number is registered, which Sera's login already does, and the login rate limit holds back mass checking.
- Compliance scope: India's Digital Personal Data Protection Act 2023 and Rules 2025 (consent per purpose, a parent's verifiable consent for under 18s, erasure on request). Audit logging is required, not optional.
- No secrets in the database. Files hold only R2 keys; résumé text is never stored in a column.
- Database errors are logged as code and model only (spec 0005 AC-13); personal values never reach logs.

### Configuration required

- `MARKETPLACE_OWNER_EMAILS`: comma separated owner emails (the super admins), compared in lower case. Not a secret; set in the server `.env`, listed by name in `.env.example`. Empty means no owner, so nobody can grant admin.

### Critical test scenarios

Each scenario names the slice whose tables it needs.

- **Slice 1, happy path thread**: an owner with a verified email grants an admin; the admin creates an approved employer and a `draft` opportunity, opens it; a candidate (18 or over) applies, which creates a minimal profile; the admin moves the application to `submitted_to_employer`; an employer member with consent in place reads it without contact fields; each step leaves the expected log rows. Verifies **AC-1**, **AC-4**, **AC-7**, **AC-12**, **AC-16**, **AC-17**.
- **Slice 1, seeds**: ten engagement types with their labels after migrating; running the seed SQL again adds none. Verifies **AC-2**.
- **Slice 1, uniqueness**: `A@x.com` after `a@x.com`, a repeated phone and a repeated `google_sub` each answer 409; storing a phone without the MSG91 check is refused. Verifies **AC-3**.
- **Slice 1, one account, every way in**: a person signs up with a typed email and phone P, then signs in with WhatsApp P alone and with Google, and all three reach the same row with the same profile and applications. A verified owner signed in by WhatsApp is an admin, not an owner (grant answers 403), and is an owner again on a Google session. An OTP whose verified number differs from the number sent counts as not verified (422). A typed email with a different phone answers 409 `phone_mismatch`. A typed email on a Google verified account with no phone answers 409 `google_sign_in_required` and stores nothing. A legacy row with no phone binds the typed sign in's number. Google on an unverified row with a phone answers 409 `confirm_phone` with the last 4 digits and writes nothing; with a confirmed OTP it links and keeps the phone; with `remove` it links, clears the phone, and the old session from P is a guest afterwards, while the claim's own session (stamped with the returned `revokedAt`) resolves as the user. Google with `email_verified` false answers 422 `email_not_verified`; a second `google_sub` for the same email answers 409 `conflict`. A user with an erasure request can sign in and the request stays. WhatsApp alone with an unknown number answers 404 `no_account`. A refused sign in leaves `last_sign_in_at` and the log unchanged, and `msg91Verified: false` answers 422. A legacy typed user with a Sera session signed in with Google gets the age exemption and the Sera report link; with only typed Sera sessions (even with the same phone), neither, and the first matching Sera file is not what decides. Verifies **AC-3**, **AC-4**, **AC-17**, **AC-20**.
- **Slice 1, applications**: a second apply answers 409 with the id; applying over a hidden `admin_suggested` row returns that row with `candidate_applied_at` set; over a hidden `rejected` row reopens it as `applied`; over the candidate's own `withdrawn` row answers `not_eligible` with no id; after `apply_by` answers `not_open`. Verifies **AC-5**.
- **Slice 1, age**: 17 years and 364 days refused, 18 today allowed (India date at 23:30 UTC the day before), born 29 February turns 18 on 1 March, legacy with no birth date allowed only with a proven email (call 21), non legacy with none refused. Verifies **AC-4**.
- **Slice 1, transitions**: `rejected` → `open` refused with 422; an override without a reason refused, with a reason logged as `status_overridden`; an override to `open` under a `pending` employer still refused; moving to `interviewing` without `interview_at` refused. Verifies **AC-9**.
- **Slice 1, versions and cascade**: two loads at version 3, the second save answers 409 `stale_version`; suspending an employer with two open and one draft opportunity pauses the two, bumps their versions, logs every change, leaves the draft; approving again reopens none. Verifies **AC-10**, **AC-11**.
- **Slice 1, rollback**: a forced failure in `logChanges` leaves the status unchanged. Verifies **AC-7**.
- **Slice 1, permission**: as `yzi_app`, `UPDATE activity_log` and `TRUNCATE activity_log` fail. Verifies **AC-8**.
- **Slice 1, projection leaks**: for a `show_name` false employer the guest JSON contains neither the name (also not inside the title) nor the website nor `employer_id`; the employer's application JSON has no `email`, `phone`, `birth_date` or résumé; after `share_with_employers` is withdrawn the employer's list no longer has the candidate; an `admin_suggested` application at `shortlisted` is absent from the candidate's list; an application rejected at `shortlisted` never reaches the employer; a typed email user is never admin. Verifies **AC-12**, **AC-13**, **AC-17**.
- **Slice 1, server run**: twenty parallel applies to one pair leave one row; two parallel saves at one version leave one success; an `open` move racing a suspension never leaves an open opportunity under a suspended employer; the AC-8 permission check as `yzi_app`. Verifies **AC-5**, **AC-10**, **AC-11**, **AC-18**.
- **Slice 2, consents and guardian**: a second active consent per purpose answers 409; an under 18 user with an unverified guardian consent is refused, verified is allowed; withdrawing the guardian consent makes them not *matchable*. Verifies **AC-4**, **AC-12**, **AC-13**.
- **Slice 2, erasure and view audit**: a request hides the profile at once; the sweep deletes the person's résumé from a fake R2, blanks the personal fields, sets `notes`/log reasons to the redacted values through the function, keeps every log row, and the log holds no personal value; an admin reading a résumé writes one `viewed` row, and a failed log write shows nothing. Verifies **AC-7**, **AC-14**, **AC-15**.
- **Slice 3, assessments**: a double click leaves one `started` row; an 11 minute old `started` row is failed and a new one starts; a failed attempt does not count against the limit; the employer sees the score but not answers or tips. Verifies **AC-12**, **AC-19**.
- **Slice 4, engagements**: an engagement from an `interviewing` application refused even on override; a second engagement for one application answers 409, but one after a `cancelled` engagement is allowed; withdrawing a `selected` application with an active engagement refused; erasure waits while an engagement is `in_progress` or payment is `due`, then runs, and the blocked list shows it meanwhile; notes cannot be updated by `yzi_app`. Verifies **AC-6**, **AC-8**, **AC-14**.

## Build plan

Tracer Bullet: slice 1 is the thinnest set of tables that carries one real thread (post, browse, apply, review) plus the shared modules every later feature leans on; each later slice lands with the feature that first needs its tables. Each slice is one migration, expand only.

**Slice 1: the core thread (with features 15 and 17)**
1. Test harness first: in `server/db/testDb.js` (and the `db:dev` shadow database) create roles `yzi_owner` and `yzi_app`, run the spec 0005 default privileges for `yzi_owner`, and apply migrations under `SET ROLE yzi_owner`; tests that need the app role use `SET ROLE yzi_app`. If PGlite cannot do roles, say so in the test file and prove AC-8 on the server only. Satisfies **AC-1**, **AC-8**, **AC-18**.
2. Migration `marketplace_core`: the enums used so far; `users`, `admin_grants`, `consents`, `guardian_consents`, `tags` (with the engagement type seed), `files`, `employers`, `employer_members`, `opportunities` (sequence restarted at 1001), `opportunity_tags`, `candidate_profiles`, `applications`, `activity_log`; every check and partial unique index as hand SQL, FK indexes, and the unconditional `REVOKE` on `activity_log`. Satisfies **AC-1**, **AC-2**, **AC-3**, **AC-5**, **AC-8**, **AC-13**, **AC-16**.
3. Pure modules in `netlify/lib/marketplace/`: `transitions.js`, `age.js`, `personalFields.js`, `projections.js`, `slug.js`, `employmentType.js`, `maskedLabel.js`, each with `node --test` unit tests. Satisfies **AC-4**, **AC-9**, **AC-12**, **AC-16**.
4. `server/db/` core: `viewer.js`, `activity.js`, `versioned.js`, `status.js` (side effects table, row lock on `open`, suspension cascade), `errors.js`, `admins.js`. Satisfies **AC-7**, **AC-9**, **AC-10**, **AC-11**, **AC-17**.
5. `server/db/` repositories: `users.js`, `profiles.js` (minimal profile and age rule; the full save comes in slice 2), `consents.js` (grant and withdraw), `tags.js`, `employers.js`, `opportunities.js`, `applications.js`; the slice 1 scenarios. Satisfies **AC-3**, **AC-4**, **AC-5**, **AC-12**, **AC-13**, **AC-18**.
6. `scripts/mark-legacy-sera-users.mjs` (call 7), idempotent, with a dry run that prints only a count. Run it once on the server right after the deploy that applies this migration. Satisfies **AC-4**.
7. Deploy, confirm `migrate deploy` on Postgres 18, and run the slice 1 server run scenario. Add `MARKETPLACE_OWNER_EMAILS` to `.env.example` and the server `.env`. Satisfies **AC-1**, **AC-5**, **AC-8**, **AC-10**, **AC-11**, **AC-17**, **AC-18**.

**Slice 1 follow on: one account, every way in (before feature 15 ships any sign in route)**

7a. Migration `sign_in_linking`: the nullable `users.sessions_revoked_at` column, additive. Satisfies **AC-1**, **AC-20**.
7a also updates the PGlite harness and hand written migration SQL as every migration does (call 2).
7b. `users.js`: replace `upsertOnSignIn` with `signInWithGoogle`, `signInWithPhone` and `signInWithTypedEmail`, add `removePhone`, each locking the row and following *Sign in paths*. `errors.js` gains constructors that carry their own error name and body: `confirm_phone` (409, `phoneHint` only), `phone_mismatch` and `google_sign_in_required` (409), `no_account` (404), `email_not_verified` (422). `viewer.js`: `resolveViewer` takes `issuedAt` and `method`. New `seraLink.js` (`emailProven`, `latestGoogleSeraSession` over `listSessions`), used by `profiles.js` for AC-4 (c) and by the Sera report link. Move every caller of `upsertOnSignIn` and `resolveViewer` to the new signatures: `server/db/marketplaceModel.test.js`, `server/db/marketplaceRepos.test.js` and `ops/postgres/model-server-check.mjs` (test owners and admins sign in by Google, so `email_verified_at` is set). Then add the slice 1 scenario "one account, every way in". Deploy the backend; no route calls these yet, so nothing live changes. Satisfies **AC-3**, **AC-4**, **AC-17**, **AC-20**.

**Slice 2: profile details, guardians and erasure (with features 21 and 22)**

8. Migration `profile_details`: `profile_tags`, `profile_experiences`, `profile_educations`, `profile_certifications`, `profile_languages`; the `tags.json` data migration; function `erase_subject_text` (redacting `activity_log.reason` for now) with `EXECUTE` granted to `yzi_app`. Satisfies **AC-1**, **AC-2**, **AC-14**.
9. Full `saveProfile` and `setAvailability`; guardian functions in `consents.js`; `erasure.js` with the 6 hourly sweep started from `server/index.js` only when `MARKETPLACE_DATABASE_URL` is set; the view audit wired for résumé and contact reads; the slice 2 scenarios. Satisfies **AC-4**, **AC-12**, **AC-13**, **AC-14**, **AC-15**.

**Slice 3: assessments (with feature 28)**

10. Migration `assessments`: `assessment_attempts` with its checks and the partial unique index; `assessments.js`; score only versus full projections; the slice 3 scenarios. Satisfies **AC-1**, **AC-12**, **AC-19**.

**Slice 4: fulfilment (with features 35 to 37)**

11. Migration `fulfilment`: `engagements` (partial unique on active ones), `notes`, the `REVOKE` on `notes`, and `erase_subject_text` replaced to also redact `notes.body`; `engagements.js`, `notes.js`, engagement and payment maps in `status.js`, erasure blocking switched on with `listBlockedErasures`; the slice 4 scenarios. Satisfies **AC-1**, **AC-6**, **AC-8**, **AC-12**, **AC-14**.

**Slice 5: distance search (with the first feature that searches by distance)**

12. Add PostGIS to the test harness (or test geo queries on the server only, decided by that feature), then a migration adding the nullable `location` and `centre` columns (`Unsupported("geography(Point,4326)")`, hand written SQL, GiST indexes) per spec 0005 rule 8. Satisfies **AC-1**.

## Consequences

**Positive**:
- Features 15 to 38 add to a known model; there are no renames, no data moves and no second application table to merge.
- One log answers "who changed what" for every record, and erasure only redacts text in it through one audited function.
- Access lives in one tested place (projections), so a leak is a failing test, not a code review hope; a typed email can never become an admin.
- One person, one account: Google, WhatsApp and typed email all reach the same profile, applications and rights, so nobody loses anything by switching. A stranger who types someone's email gets nothing without that account's WhatsApp number. Email codes can be added later without changing the model.

**Negative / tradeoffs**:
- More tables and rules up front than the core loop strictly needs; slice 1 alone is 13 tables, 7 pure modules and 13 database modules, three days before launch.
- Access control is only in application code: a bug in a projection or a raw query outside `server/db/` can leak data, and the database will not stop it.
- The version check means admins sometimes see "changed by someone else, reload" and redo an edit.
- Polymorphic `entity_id` columns have no foreign key, so a log row can point at nothing if a bug writes a wrong id.
- Personal values are missing from the log, so "what was the old phone" cannot be answered later.
- Birth dates are stored for everyone new, which is more personal data to protect than a tick box.
- The legacy snapshot copies Sera emails and first names into Postgres at launch, a second home for that data; legacy users who signed in to Sera with a typed email must give a birth date until they sign in with Google.
- One `SECURITY DEFINER` function can write to the append only tables; it must stay narrow and be reviewed whenever it changes.
- Erasure blocked by an unpaid or disputed engagement can wait a long time; the blocked list makes that visible but does not solve it.
- Until email codes arrive, a typed email account stands on its WhatsApp number alone. A person who loses that number can get back in only through Google (which works only if the email is a Google account); there is no admin reset in the pilot.
- If a stranger typed someone's email first and bound their own number (including on a legacy row), the stranger could use that account until the real owner signs in with Google. Their own data on it stays after the claim, and the owner has to clean it up. Admin rights are never at risk, because they need `email_verified_at`, which only Google sets for now.
- An owner signed in by WhatsApp can do admin work but must sign in with Google to grant or revoke admin.
- A Google account with no phone can't add one by a typed sign in: the person signs in with Google once and adds the number from their profile.
- A typed email user can't be an admin until email codes arrive (admin needs a proven email).
- The legacy exemption and the Sera report link read every Sera session file for that email (detail views only). A legacy user who only ever typed their email in Sera gets neither until they sign in with Google once.
- The refusal reasons tell anyone that an email or number is registered here (as Sera does); the sign in rate limit is what holds back mass checking.
- Native enums need a two step migration to add and then use a new value.
- PGlite tests run on one connection, so real concurrency is proven only in the server run.

**Neutral**:
- Many checks live as hand written SQL, outside `schema.prisma`; each migration comment names them.
- Starter tag lists are product data kept in git.

## Follow-up

- [ ] The business team (Anurag, Shubham) reviews the starter skills, industries and cities in `prisma/seed/tags.json` before slice 2.
- [ ] Feature 15 must supply the signed in user id, set `email_verified_at` only from Google's verified email, store phones only after the server MSG91 check, require an email at marketplace sign in, and update `last_active_at`.
- [ ] Feature 15 (call 21): stamp every session with `issuedAt` (epoch milliseconds, at least the returned `revokedAt`) and `method`, and pass both to `resolveViewer` on every request; sessions from before this have no `issuedAt` and become guests, as intended. Pass `msg91Verified: true` only when `msg91NumberMatches` holds. Add a per phone limit beside the per IP login limit. Offer three ways in (Google, WhatsApp number, typed email plus WhatsApp), all behind the login rate limit. Screens: `confirm_phone` shows "Is …3210 your WhatsApp? Confirm it or remove it"; `phone_mismatch` shows "Use the WhatsApp number on this account, or sign in with Google"; `google_sign_in_required` shows "Sign in with Google, then add your number in your profile"; `no_account` asks for an email.
- [ ] Email one time codes (later, your call on 29 Nov): a correct code sets `email_verified_at` like Google does. It needs its own small spec (code table, expiry, attempt limit, Resend sender).
- [ ] Sera login (live, outside this spec, needs your OK): `/api/sera/login` checks that the WhatsApp OTP token is valid but not that MSG91 verified the number typed, so the "reopen only from the same number" rule rests on an unproven number. Copy the `msg91NumberMatches` check from `/api/sera/phone-login` as a separate small fix (`/debug`).
- [ ] Rerun `/check verify` for slice 1 after tasks 7a and 7b: `verify.md` and `docs/reviews/2026-11-29-feat-sera-vapi-squad.md` predate AC-20 and name `upsertOnSignIn`.
- [ ] Feature 21 owns the consent wording, the policy version strings and the parent's OTP flow; check the notified DPDP Rules 2025 text for verifiable parental consent and the erasure time limit before it ships (the official pages could not be fetched on 29 Nov).
- [ ] Owner decision for feature 21: whether an erasure request also deletes that person's Sera Interview sessions and résumé (Sera is out of this spec, call 18).
- [ ] Decide a retention rule (for example anonymise after a set time idle) once the pilot has run; `last_active_at` is there for it.
- [ ] Root `AGENTS.md` (for `/sync`): the marketplace module layout (`netlify/lib/marketplace/`, `server/db/` repositories), `MARKETPLACE_OWNER_EMAILS`, the rule that only `server/db/` writes marketplace rows, and the `erase_subject_text` exception.
- [ ] The `prisma/schema.prisma` header says PGlite runs Postgres 17, spec 0005 says 19; run `SHOW server_version` in the harness and fix the comment. No migration may use anything newer than Postgres 18.
- [ ] Spec 0005 follow-up "Feature 14 designs its tables to the table rules" is met by this spec; tick it there.

## References

See [rationale.md](rationale.md#references).
