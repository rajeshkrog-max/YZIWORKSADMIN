# 0008. Candidate side: navigation, search, consent, profile, matches and My Work

**Date**: 2026-11-30
**Status**: In Progress

## Summary

This spec builds everything a candidate touches after spec 0007: a site navigation that knows who is signed in, real search and filters on Find Work, a profile with work preferences, skills and a résumé, a clear consent for using that profile, a list of jobs that fit them, and a My Work page with their applications and statuses. Applying now needs a ready profile first, so HR gets usable details on every applicant. HR gains a simple status menu per applicant, and the candidate sees each change. It uses the tables spec 0006 designed; the new database pieces are the `profile_tags` table and a few extra columns on the `public_jobs` view.

Covers scope features 16, 18, 21, 22, 23 and 24 (they share one profile, one consent and one page frame, so they are one decision). Amends spec 0007 (AC-20 apply form, `/me` shape, HR applicant view and its security text) and spec 0006's application state machine (one added move). A cross check on another model (30 Nov) found 28 gaps; all are resolved below.

## Requirements

**User stories**:
- As a visitor, I want to search and filter real jobs and share a filtered link.
- As a candidate, I want one profile with the work I want, my city, skills and résumé, so I apply in one tap and see jobs that fit me.
- As a candidate, I want to know and control what YZI does with my profile.
- As a candidate, I want one page showing my applications and where each stands.
- As HR, I want each applicant's profile and résumé, and a way to move them along that the candidate can see.

**Acceptance criteria**:

Navigation (feature 16)
- **AC-1**: Every page, on desktop and phone, shows the same navigation items. Signed out: Find Work, Meet Ai Sera, About Us, Sign in. Signed in: Find Work, Meet Ai Sera, About Us, My Work, and an avatar menu with My profile, HR workspace (`/hr/jobs`, HR only) and Sign out. The main site `Navbar` gets the same items (owner choice, 30 Nov); its look, its Apply Now button and every page's content stay as they are. Until `me` loads, or if it fails, the signed out items show (no flicker, no error). The live Sera interview screens keep their own frame and show no navigation.
- **AC-2**: Signing in without a `next` lands on `/my-work` (was `/jobs`). A `next` still wins (spec 0007 `safeNext`).

Search and filters (feature 18)
- **AC-3**: Find Work filters by keyword, engagement type, city, work mode, skills and minimum pay. Different filters combine with AND; several skills combine with OR. They run on the server, results stay keyset paginated, and the page address holds them (`/jobs?q=&type=&city=&mode=&skill=&skill=&pay=&unit=&for=me`), so a reload or a shared link restores the same view. A cursor holds only the position (and the mode, plain or ranked); filters are sent again on every call; a cursor from another mode answers 400 `invalid`.
- **AC-4**: Keyword rule: `q` is trimmed, split on spaces into at most 5 tokens of 2 or more characters (tokens made only of `*` are dropped, extra tokens ignored). Every token must match (AND). A token matches when it appears, case insensitive and with `%` and `_` escaped, in the title, description, a skill label or the city label, or the company name where allowed, or when `word_similarity(token, title) >= 0.4` (pg_trgm, for typos). The company name counts only for signed in people with a verified email (`email_verified_at` set); guests and unverified typed email accounts search like guests, against the masked `public_jobs` columns only, so a masked company's real name never matches, never shows and cannot be probed.
- **AC-5**: Minimum pay needs both `pay` (a whole number of rupees, 1 to 10,000,000) and `unit` (hour, day, week, month, year, shift, task, project); one without the other answers 400 `invalid`. A job matches when its pay unit equals `unit`, pay is disclosed, and its top pay (`pay_max_paise`, else `pay_min_paise`) is at least `pay × 100`.
- **AC-6**: Other validation: `mode` is `on_site`, `remote`, `hybrid` or `any`, and matches jobs with that mode or with `any`; `type`, `city` and `skill` are active tag slugs of that kind; an unknown slug or more than 5 `skill` values answers 400 `{"error":"invalid","field":…}` and the page drops that parameter and loads again. An empty result shows "Nothing matches yet" with Clear filters; a failed load shows an error with Try again. Only public jobs appear; expired ones keep spec 0007's greyed "Recently closed" treatment and also obey the filters.

Consent (feature 21)
- **AC-7**: Profile consent version is `PROFILE_CONSENT_VERSION` (starting `2026-11-30`). The profile form shows the required tick "YZI may use my profile to match me with work" (`profile_processing`) whenever the person has no active `profile_processing` row at this version, including people who ticked spec 0007's apply consent (that older row, version `2026-11-29`, was for one application). Saving with the tick withdraws any older active row and inserts the new one in one transaction (spec 0006 AC-13: one active row per purpose). An optional tick, "YZI may share my profile with employers it matches me with" (`share_with_employers`, off by default), is offered on the first save. No marketing tick. Each row stores purpose, version and time.
- **AC-8**: After the first save, only the Privacy block on `/profile` changes consents (`PUT me/consents`). It lists both consents with dates and a switch each. Turning `share_with_employers` on needs an active current `profile_processing` (else 422 `consent_required`). Turning `profile_processing` off withdraws both rows; the candidate leaves Jobs for you and Matches for me at once, the profile becomes read only (save answers 422 `consent_required`), applying answers 422 `profile_required` with `missing:["consent"]`, and past applications stay. Turning it on again adds new rows. The résumé is kept (hidden from HR, AC-19); deletion is the separate erasure request of spec 0006.
- **AC-9**: The Terms page gains a "Your profile" privacy section matching the consent wording and version. The wording ships only after an owner (Anurag or Shivam) approves it.

Profile (feature 22)
- **AC-10**: `/profile` lets a signed in candidate create, see and edit: name, date of birth (asked only while empty; once set it cannot be changed here, a different value answers 422 `invalid` field `birth_date`), headline, about, city, work mode, wanted engagement types (from the ten), skills (up to 30), availability (available now, available from a date, not available), hours per week, expected pay with unit, and a résumé. PUT is a full replace of the editable fields; an omitted `birthDate` never clears it. `GET me/profile` returns `profile: null` and no version when no row exists; a PUT without `version` creates the row (a race on the unique user answers 409 `stale_version`); with a row, `version` is required (422 `invalid` without it) and a stale one answers 409 and the page offers to reload. Every successful save adds 1 to the version, including changes only to tags, name or birth date.
- **AC-11**: A profile is *ready* when it has a name, an age rule pass (birth date 18 or over, or spec 0006's legacy Sera proof, checked only while `birth_date` is empty), a work mode, a city unless work mode is Remote, at least one wanted engagement type, and an active `profile_processing` at the current version. The missing codes are `name`, `birth_date`, `work_mode`, `city`, `engagement_type`, `consent`; `invalid` errors return `field` with the same names (plus `headline`, `about`, `skills`, `availability`, `available_from`, `hours_per_week`, `expected_pay`). Tags must be active and of the right kind. Under 18 shows spec 0007's `UNDER_18_MESSAGE` and saves nothing.
- **AC-12**: Résumé: one PDF (checked by its `%PDF-` signature, not the name), up to 5 MB, sent as `application/octet-stream`, stored in R2. Upload needs an existing profile row (the control is disabled until the first save). Order: put the new object, then in one transaction add the `files` row and point `resume_file_id` at it and set the old row's `deleted_at`, then delete the old object (a failed delete is logged, not shown). Shown to the candidate as "Résumé (PDF)" with size and upload date; downloaded as `Resume-<first name>.pdf`. The candidate can remove it. Only the candidate, and HR, admins and owners through an application (AC-19), can download it; every staff download is logged (entity `application`, field `resume`) before the bytes are sent, and a failed log write sends nothing.
- **AC-13**: Applying needs a ready profile. Apply's check order is: 401 signed out; 404 hidden or unknown; 403 `not_open`; 409 already applied (visible row); 422 `age_rule`; 422 `{"error":"profile_required","missing":[…]}`. The job page sends `profile_required` to `/profile?next=<job path>` with known fields filled in; after a successful save the person returns to the job, where Apply asks only for the optional note. The apply body is `{ note }` only (spec 0007's `name`, `birthDate` and `consent` are gone), and `GET me` returns `profileReady` and `missing[]` instead of spec 0007's `needs`. This holds for people who applied before with the quick form.

Relevant jobs (feature 23)
- **AC-14**: A job is relevant to a candidate with a ready profile when it is public and not expired, they have not applied to it (any status but withdrawn), its engagement type is one they want, and its place fits: the job's work mode is `remote` or `any`, or the profile work mode is `any`, or the job's city is the profile city. A profile with work mode `remote` sees only `remote` and `any` jobs. Rank: shared skill count (descending), then newest, then id; computed in SQL. The reason reads `Matches: <type label>, <place>[, <n> skill|skills]`, where place is `Remote` for a remote or any job, else the job's city label, and the skills part is left out at 0; one table driven test pins the format.
- **AC-15**: `me/matches` returns `state`: `ok`, `incomplete` (with `missing[]`) or `consent_withdrawn`, and the UI shows a different prompt for each (finish profile, or turn consent back on). With no matches it shows "No matches yet" with links to edit preferences and browse all jobs. Two candidates with different preferences see different lists.
- **AC-16**: Find Work shows a "Matches for me" switch to a signed in person with a ready profile (`for=me`); a guest sees it as a "Sign in to see your matches" link instead of calling the API. It combines with the filters by AND (a filter narrows the profile's preferences; a city filter for another city simply returns nothing). Each card shows its reason line. `for=me` as a guest answers 401; with no ready profile, 422 `profile_required`.

My Work (feature 24)
- **AC-17**: `/my-work` (signed in only; guests are sent to sign in) shows, for the signed in person only: a greeting and profile summary with Ready or a list of what is missing; a Sera block linking to the practice interview at `/meet-sera` (the quick assessment arrives with feature 28); Jobs for you (top 6, with a link to Find Work `?for=me`); and My applications. My applications lists the rows spec 0006 AC-12 lets a candidate see (`listOwn`), sorted by created time then id, newest first, paginated, each with job title, company as they may see it, date (`candidate_applied_at`, else `submitted_to_employer_at`) and status label. A job no longer listed shows its title with "No longer listed" and no link. It works on a phone.
- **AC-18**: On the HR job page each applicant who applied (`candidate_applied_at` set) has a status menu offering only the moves the state machine allows HR from the current status: Applied, Shortlisted, Interviewing, Selected, Not selected (`rejected`). `submitted_to_employer` and `withdrawn` are not offered. Selected and Not selected ask to confirm (they cannot be undone); Not selected takes an optional reason (`status_reason`, HR only). Moves carry the version (409 when stale), and are logged with the HR actor. PATCH on a row without `candidate_applied_at` answers 404. The candidate sees the new status on My Work at the next load. Candidate labels: Applied, Shortlisted (also for `submitted_to_employer`), Interviewing, Selected, Not selected, Withdrawn.
- **AC-19**: The HR applicant card shows name, email, phone, note and status for every applicant; and city, headline, wanted engagement types, skills, availability, expected pay and a résumé download (logged, AC-12) only while the candidate has an active `profile_processing` consent and no erasure request (otherwise those fields are absent and the résumé answers 404). Birth date, about and assessments are never shown here. Opening the list writes one `viewed` row naming `email,phone,profile` (spec 0007 AC-21, widened).

## Decision

**Chosen option**: Option 2: one profile with server side search and rule based matching on the existing data model.

Build the candidate side on spec 0006's tables (`candidate_profiles`, new `profile_tags`, `consents`, `files`, `applications`). Search runs as SQL filters on the `public_jobs` view for everyone (it stays the single visibility rule), with a separate signed in query that may also match real company names. Matching is an explainable rule computed in SQL at read time. The profile is the gate to apply. Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch** (target; spec 0006 designed all of it):

| Object | Change | Detail |
|---|---|---|
| `profile_tags` | **new table** | `id uuid`, `profile_id` FK candidate_profiles (cascade), `tag_id` FK tags (restrict), `created_at`; unique (`profile_id`, `tag_id`); index `tag_id`. Holds wanted engagement types and skills only. |
| `public_jobs` view | **columns added at the end** (`CREATE OR REPLACE VIEW`, same `security_barrier`, masking and grants) | `engagement_type_tag_id`, `city_tag_id`, `city_slug`, `skill_tag_ids uuid[]`, `skill_slugs text[]`, `pay_disclosed`, `pay_min_paise`, `pay_max_paise`, `pay_unit` (when not already present) |
| `candidate_profiles` | none | `headline`, `about`, `city_tag_id`, `work_mode`, `availability`, `available_from`, `hours_per_week`, `expected_pay_paise`, `expected_pay_unit`, `resume_file_id`, `version` |
| `users` | none | `name`, `birth_date`, `email_verified_at` |
| `consents` | none | `purpose` (`profile_processing`, `share_with_employers`), `policy_version`, `granted_at`, `withdrawn_at` |
| `files` | none | `kind = resume`, `bucket`, `r2_key`, `content_type`, `size_bytes`, `sha256`, `uploaded_by_id`, `created_at`, `deleted_at` |
| `applications` | none | `status`, `status_reason`, `version`, `candidate_applied_at`, `submitted_to_employer_at`, `created_at`, `note` |

No trigram index at launch volume (hundreds of jobs; a scan is milliseconds); add a GIN trigram index on `opportunities.title` past about 5,000 jobs.

**State transitions** (application, spec 0006 plus one move): `applied → shortlisted | rejected | withdrawn`; `shortlisted → interviewing` (**new**, A) `| submitted_to_employer | rejected | withdrawn`; `submitted_to_employer → interviewing | selected | rejected | withdrawn`; `interviewing → selected | rejected | withdrawn`. HR acts as `A`, as in spec 0007.

**Query paths**:
- Guests and unverified accounts: `server/db/publicJobs.js` gains the filters over `public_jobs` only (its lint rule forbidding `opportunities` stands).
- Verified signed in people: new `server/db/signedInJobs.js` filters on `public_jobs` (visibility) and, for `q`, adds `pj.id IN (SELECT id FROM opportunities WHERE company_name ILIKE …)`; then loads the page rows and runs `projectOpportunity` as today.
- `for=me` and `me/matches`: the same filtered set joined with the profile's tags; the shared skill count is computed in SQL and the keyset is (score desc, sort time desc, id desc), with the score in the cursor. `matchReason` is built in `matchRules.js` for the page items only.
- One parameter parser (`jobFilters.js`) validates all filters for both paths; one test table runs every filter against both.

**API surface** (all under `/api/marketplace/`; spec 0007's Origin, `X-YZI-Client` and no-store rules apply):

| Endpoint | Method | Key inputs | Key outputs | Auth, limit | Key errors |
|---|---|---|---|---|---|
| `jobs` | GET | `cursor`, `q`, `type`, `city`, `mode`, `skill` (≤5), `pay` + `unit`, `for=me` | `items[]` (+ `matchReason` with `for=me`), `nextCursor` | public; reads 120/min | 400 `invalid`, 401 (`for=me` guest), 422 `profile_required` |
| `tags` | GET | `kind` (engagement_type, city, skill), `q` (prefix), `limit` (≤100, default 50) | `{id, slug, label}[]`; skills: those on at least one public job, plus the signed in person's own | public; reads | 400 `invalid` |
| `me` | GET | none | spec 0007 shape with `profileReady`, `missing[]` (no `needs`) | signed in; reads | 401 |
| `me/profile` | GET | none | `profile` or null, `version`, `user {name, birthDate?}`, `consents[]`, `ready`, `missing[]`, `resume {sizeBytes, uploadedAt}?` | signed in; reads | 401 |
| `me/profile` | PUT | `version?`, `name`, `birthDate?`, `headline`, `about`, `cityTagId`, `workMode`, `engagementTypeTagIds[]`, `skillTagIds[]`, `availability`, `availableFrom`, `hoursPerWeek`, `expectedPayPaise`, `expectedPayUnit`, `consentProfile`, `consentShare` | same as GET | signed in; 30/hour | 422 `invalid`/`consent_required`/`age_rule`, 409 `stale_version` |
| `me/consents` | PUT | `purpose`, `granted` | `consents[]` | signed in; 30/hour | 422 `invalid`/`consent_required` |
| `me/resume` | PUT | raw PDF body (octet-stream, ≤5 MB route limit) | `resume {sizeBytes, uploadedAt}` | signed in; 10/hour | 413 `too_large`, 415 `not_pdf`, 422 `profile_required` (no row), 422 `consent_required` |
| `me/resume` | DELETE / GET | none | 204 / the PDF | signed in, own; reads | 404 |
| `me/applications` | GET | `cursor` | `items[] {id, status, label, date, job {ref, slug, title, company, listed}}`, `nextCursor` | signed in; reads | 401 |
| `me/matches` | GET | `limit` (≤20, default 6) | `state`, `missing[]`, `items[]` with `matchReason` | signed in; reads | 401 |
| `jobs/:ref/apply` | POST | `note` | as spec 0007 | signed in; spec 0007 limits | order in AC-13 |
| `hr/jobs/:ref/applications` | GET | `cursor` | spec 0007 items plus `version`, `candidateAppliedAt`, `profile` (hr_applicant view or null) | HR | as spec 0007 |
| `hr/applications/:id` | PATCH | `version`, `status`, `reason?` | the application | HR; 120/hour per user | 404, 409 `stale_version`, 422 `transition_not_allowed` |
| `hr/applications/:id/resume` | GET | none | the PDF, attachment, no-store | HR; 60/hour per user | 404 |

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| Nav | signed in, HR | `GET me` (spec 0007 `useMe`); signed out items until it resolves |
| Search | keyword match | AC-4 over `public_jobs` columns; real company via `opportunities.company_name` only for verified signed in viewers |
| Search | type, city, skill, mode | view columns `engagement_type_slug`, `city_slug`, `skill_slugs`, `work_mode` |
| Pay filter | top pay | view `pay_max_paise`, else `pay_min_paise`, where `pay_disclosed` and `pay_unit = unit` |
| Cursor | position | `{mode, score?, sortAt, id}` encoded by the route |
| Profile save | consent version | `PROFILE_CONSENT_VERSION` in `consentText.js` |
| Profile save | age | `users.birth_date` vs India today; legacy proof only when empty (spec 0006 AC-4) |
| Ready, missing | codes | `profileRules.js` pure function over a plain `{user, profile, tags, consents}` input, used by `me`, `me/profile`, `me/matches`, apply |
| Résumé | bucket, key | `R2_BUCKET_NAME`, key `marketplace/resumes/<userId>/<fileId>.pdf` |
| Résumé | size, sha256, date | from the bytes; `files.created_at` |
| Résumé | download name | `Resume-<first word of users.name>.pdf` |
| Matches | relevance, score | SQL per AC-14 over `profile_tags`, `candidate_profiles.city_tag_id`, `work_mode` and view tag columns |
| Matches | reason | `matchRules.matchReason` from tag labels, job work mode and the shared count |
| My Work | date | `candidate_applied_at ?? submitted_to_employer_at` |
| My Work | listed | whether the job is still public (`isPublicJob`) |
| My Work | status label | `applications.status` → AC-18 labels |
| HR menu | allowed moves | `TRANSITIONS.application[current]` entries whose actors include `A`, minus `submitted_to_employer` and `withdrawn` |
| HR profile fields | shown or not | active current `profile_processing` and no `erasure_requested_at` |
| HR actions | actor | `actorOf(viewer)` (kind `hr`, `admin` or `owner`) |

**Key invariants**:
- One `profile_tags` row per (profile, tag); only active `engagement_type` and `skill` tags; city stays in `city_tag_id`.
- One active consent row per (user, purpose); a profile save never succeeds without an active current `profile_processing`.
- At most one live résumé per profile; R2 put happens before the database points at it, and the old object is deleted only after.
- `publicJobs.js` never names `opportunities`; the real company name is searchable only for verified signed in viewers.
- Matches are computed at read time, never stored.
- `users.birth_date` is written only while empty.

**Security model**:
- Candidates read and write only their own profile, consents, résumé and applications (viewer's `userId`); `me/*` routes ignore any id in the request.
- HR, admins and owners read applicant profile fields and résumés only through an application the candidate made, only while the consent rule in AC-19 holds, through a new `projectProfile` mode `hr_applicant` (AC-19 fields only). This amends spec 0007's security text ("HR may not read candidate profiles") for applicants of their jobs.
- Résumés are served by the backend with `Content-Disposition: attachment`, `Content-Type: application/pdf`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`; no public R2 links; the file name never goes in a URL.
- Compliance: India's DPDP Act 2023 (purpose specific consent, withdrawal as easy as giving, a record of each). Audit logging is required.

**Configuration required**: none new. Uses `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` (already on the server) and spec 0007's session settings. `server/index.js` raises the body limit to 5 MB for `PUT me/resume` only, as it does for the import route.

**Critical test scenarios**:
- Happy path: a new candidate taps Apply, gets `profile_required`, saves a ready profile with consent, returns, applies with a note; HR sees the profile and résumé and moves them to Shortlisted; My Work shows Shortlisted. Verifies AC-10, AC-11, AC-13, AC-17, AC-18, AC-19.
- Masking: a guest, and an unverified typed email account, searching for a masked job's real company get no result and no response contains the name; a verified account finds it. Verifies AC-4.
- Filters: type plus city plus two skills plus pay 500 a day returns exactly the matching jobs on both paths; the address restores them; `pay` without `unit` answers 400. Verifies AC-3, AC-5, AC-6.
- Matching: two candidates (Part time Pune, and Remote only) get different lists and the pinned reasons; an applied job drops out; paging through `for=me` returns each job once. Verifies AC-3, AC-14, AC-15, AC-16.
- Consent off: after turning profile consent off, save answers 422, Jobs for you shows the consent prompt, apply answers `profile_required` with `consent`, HR loses profile fields and the résumé, past applications remain. Verifies AC-8, AC-19.
- Old consent: a person who ticked the 0007 apply consent is asked for the new tick on the first profile save; afterwards exactly one active `profile_processing` row exists. Verifies AC-7.
- Résumé: a renamed .png answers 415; 6 MB answers 413; upload before the first save answers 422; another person's résumé answers 404; a failed log write sends no bytes. Verifies AC-12.
- Permission and staleness: a candidate calling `PATCH hr/applications/:id` gets 403, a guest 401; two HR tabs change one status, the second gets 409; PATCH on an admin suggested row gets 404. Verifies AC-18.

## Build plan

Tracer Bullet: the first slices run the new apply path end to end (profile, consent, apply, HR, My Work); later slices thicken one strand each.

1. [x] Migration: create `profile_tags`; replace `public_jobs` adding the AC tag and pay columns at the end (same masking, `security_barrier`, grants); Prisma model and relations. Satisfies AC-3, AC-10, AC-14.
2. [x] Pure modules: `profileRules.js` (`profileMissing`, `isProfileReady`, field validation, missing codes), `PROFILE_CONSENT_VERSION` and texts in `consentText.js`, `jobFilters.js` (parse and validate), `matchRules.js` (`matchReason`), the status label map, the `shortlisted → interviewing` transition, the `hr_applicant` projection mode. Table driven unit tests. Satisfies AC-4, AC-5, AC-6, AC-7, AC-11, AC-14, AC-18, AC-19.
3. [x] Repository: `saveProfile` (create or versioned update, tags, consents swap, birth date rule, forced version bump, logs), `getOwnProfile`, `setConsent`; apply's new order and `profile_required`; `GET me` with `profileReady`. Satisfies AC-7, AC-8, AC-10, AC-11, AC-13.
4. [x] Routes `GET/PUT me/profile`, `PUT me/consents`, public `GET tags`; rate limits; contract test entries. Satisfies AC-7, AC-8, AC-10.
5. [x] `/profile` page (form, Privacy block, `next` return) and the job page's redirect on `profile_required`; apply form reduced to the note. Satisfies AC-8, AC-10, AC-11, AC-13.
6. [x] `GET me/applications`, `PATCH hr/applications/:id`, the widened HR applicants payload; HR status menu with confirms; `/my-work` with summary, Sera block and applications. Satisfies AC-17, AC-18, AC-19.
7. [x] `me/matches` and `jobs?for=me` (SQL score and keyset); Jobs for you on My Work; Matches for me switch on Find Work. Satisfies AC-14, AC-15, AC-16.
8. [x] Filters on `GET jobs` for both paths (`publicJobs.js`, new `signedInJobs.js`) with position only cursors; Find Work filter bar bound to the address. Satisfies AC-3, AC-4, AC-5, AC-6.
9. [x] Résumé: `PUT/DELETE/GET me/resume`, `GET hr/applications/:id/resume` (logged first), route body limit, a `deleteResumeForUser()` helper for spec 0006's erasure job to call; upload control on `/profile`, download on the HR card. Satisfies AC-12, AC-19.
10. [x] Navigation: shared nav items in `Navbar` and `MpShell`, My Work and the avatar menu, sign in default to `/my-work`. Satisfies AC-1, AC-2.
11. [x] Terms "Your profile" section with the consent wording and version; owner approval recorded in `verify.md`. Satisfies AC-9.
12. Spec 0007 and 0006 pointer notes (AC-20, `/me`, security text, state machine); `verify.md`; then `/check verify`, `/test`, `/check review`. Satisfies all.

## Consequences

**Positive**:
- HR gets a usable profile and résumé on every applicant, and candidates see where they stand.
- Search and matching need no new service: SQL plus small pure modules, all testable; masking stays in the database view.
- Consent is per purpose, versioned and withdrawable, as India's data law expects.

**Negative / tradeoffs**:
- Profile first adds a step before the first application; some people will drop off. Prefilled fields and a short ready rule keep it near a minute.
- Everyone who applied under spec 0007 must tick the new consent once, because the old tick covered one application only.
- Résumé files bring storage, a private download path to guard, and erasure work (the helper ships now; the erasure job is spec 0006 slice 2).
- Two search paths must stay in step; the shared parser and one test table cover both.
- The main navbar now calls `GET me` on every marketing page (one small no-store request per page view).
- Without a trigram index, keyword search slows past several thousand jobs.

**Neutral**:
- Spec 0007 AC-20, its `/me` shape and its HR security text are amended; spec 0006's application machine gains one move.
- The quick Sera assessment (feature 28) later replaces the Sera block's link.

## Follow-up

- [ ] Owner approval of the consent wording and the Terms section (AC-9) before launch.
- [ ] Experience, education, languages and certifications on the profile (spec 0006 tables) next week.
- [ ] Erasure job (spec 0006 slice 2) must call `deleteResumeForUser()`.
- [ ] Trigram index on job titles when jobs pass about 5,000.
- [ ] A candidate "withdraw application" action (the Withdrawn label already exists).

## Rationale

Reasoning and options: see [rationale.md](rationale.md).
