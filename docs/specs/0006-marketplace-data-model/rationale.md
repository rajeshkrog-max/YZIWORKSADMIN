# 0006. Marketplace data model: rationale

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

> ⚠️ Premise note: the model is designed for 25 features, and the deadline is 30 Nov with operations from 1 Dec. Designing the whole target is right (the data model is the costliest thing to redo), but building it all now is not. Slicing the migrations by feature keeps launch work to the core thread, and later tables land with the features that need them. Two prerequisites have no spec yet: the session that tells the backend who is signed in (feature 15) and the consent wording and parent OTP flow (feature 21). This spec states what it needs from each and does not decide them.

The marketplace (scope epic *Work marketplace*, 23 Nov plan) turns YZI Works from a site with a paid interview into a place where candidates, employers and the YZI team meet around real work: ten engagement types, from full time jobs to hyperlocal tasks. Spec 0005 settled the store (PostgreSQL 18 through Prisma 7, table rules, PGlite tests). What it left open is the shape of the records, which every one of features 15 to 38 builds on. A wrong shape found after launch means renames and data moves on a live system holding personal data.

The forces: one account per person shared with the Sera Interview (keyed by email, with a WhatsApp verified phone); employers that sign themselves up and wait for approval; employer names hidden unless the client agrees; humans deciding every match, hire and payment, so every status change needs who, when and why; India's data protection law (consent per purpose, a parent's consent for under 18s, erasure on request), with students applying for internships; a small team that must build and run it on one 3.8 GB server. Expected volume is small (hundreds of opportunities, thousands of candidates in the pilot), so clarity and safety outweigh query speed.

## Options considered

### Shape of a candidate's link to an opportunity

**One application row with an origin (chosen).** Applying, admin shortlisting and employer intro requests all write the same row, unique per candidate and opportunity.
- Pros: no duplicates across paths; one status flow; one list per opportunity for matching.
- Cons: the status flow must serve three entry points; internal shortlists sit next to real applications and need the visibility rule in AC-12.

**Separate tables per path.** Applications, shortlist entries and intro requests.
- Pros: each table is simple and its meaning is obvious.
- Cons: one person can sit in three lists for one job; matching and dashboards must merge and dedupe.

### History of changes

**One append only activity log (chosen).**
- Pros: feature 37's single activity view is free; covers non status edits (owner, pay); one write helper.
- Cons: no foreign key on the polymorphic id; values stored as JSON, so typed reports need casting.

**A history table per entity.**
- Pros: typed columns and foreign keys.
- Cons: feature 37 must union them; edits other than status go unrecorded unless more tables are added.

### Where access is enforced

**Viewer aware projections in code (chosen).**
- Pros: fits one `yzi_app` role, Prisma's pool and PGlite tests; every rule is a unit test; quick to build.
- Cons: no safety net in the database; a raw query outside the repositories can leak.

**Postgres row level security.**
- Pros: the database refuses a leak even if the code is wrong.
- Cons: the viewer must be set per transaction through Prisma's pool; harder to test on PGlite; slower to build before 1 Dec.

### Engagement storage

**A separate engagement per placement (chosen).** Created from a selected application.
- Pros: agreed pay, dates and payment status have their own home and history; ten shift workers on one opportunity are ten rows.
- Cons: one more table and a handoff rule (only from `selected`).

**More statuses on the application.**
- Pros: fewer tables.
- Cons: one row carries matching and fulfilment fields; "completed but unpaid" crowds a single status.

### One account across Google, WhatsApp and typed email (added 29 Nov)

**One account per email, any proven way in, same things whichever way, linked like Clerk (chosen, call 21).** For now the WhatsApp OTP is the proof for a typed email; email codes come later.
- Pros: nobody loses anything by switching between Google, WhatsApp and typed email; it matches how Clerk links accounts (one owner per email, and linking only on proof); no second account to merge later; adding email codes later changes nothing in the model.
- Cons: until email codes, a typed account rests on its WhatsApp number alone; a stranger who bound their number to someone's email first keeps access until the real owner signs in with Google; one new column and a confirm step at the first Google sign in.

**Refuse typed sign in on Google verified accounts and end typed sessions there.**
- Pros: the smallest change, and a typed email can never reach a verified account.
- Cons: a typed user loses the typed way in after one Google sign in, and the account acts differently by method. You ruled this out on 29 Nov.

**Trust a typed email the same as Google, with no proof.**
- Pros: the simplest sign in for people.
- Cons: anyone can type anyone's email, including an owner's, and take the account. Clerk refuses to link unproven emails for exactly this reason.

**Email one time codes now.**
- Pros: every way in proves the email, so admin and every Sera link work for typed users too.
- Cons: a new code table, sender setup and delivery checks before 1 Dec; you chose to add it later.

## Rationale

The data model is the costliest thing to redo, and the scope's test for this feature is that no later feature needs a breaking change. That argues for designing the whole target now. The deadline argues against building it all now, so migrations are sliced by the feature that first uses each table, all additive.

Every structural choice favours one place per fact. One tag table serves engagement types, skills, cities, industries and languages, so matching, filters and admin upkeep share code, and an eleventh engagement type needs no deploy. One application per candidate and opportunity stops the "same person, three lists" problem that would hit matching (feature 35) first. One log covers every entity because feature 37 wants exactly that view. Engagements are separate because fulfilment and payment have different owners and lifecycles from hiring.

Privacy shaped the rest. Contact details never reach employers in the pilot because YZI coordinates placements and humans decide. Personal values never enter the log, so erasure can blank a person without breaking an append only table. Consent is a trail of rows, so the version a person agreed to is provable. Birth date was the owner's choice over a tick box: it allows minors with a parent's verified consent, which internships need, at the cost of holding more data. Existing Sera users are exempt through a one time snapshot, because Sera sessions carry no creation time.

Sign in (call 21) follows the model modern providers such as Clerk use: one person is one account, keyed by an email with one owner, and each way in is an identifier proven on the server. Google proves the email; the WhatsApp OTP proves the phone, and for now it is also what a typed email leans on, as Sera's login already does. An unproven email never links on its own, so a typed email reaches an account only with that account's number, and a number is never bound to an account Google verified. When Google first verifies an account, the person confirms or removes the phone on file and older sessions end, which removes a stranger's way in without taking anything from the real owner. Rights live on the account, so switching ways in changes nothing; admin still needs a proven email because owners are named by email. You set the direction on 29 Nov: no typed user loses anything, WhatsApp OTP now, email codes later, Sera's own login unchanged.

Access lives in code rather than in row level security. One `yzi_app` role, Prisma's pool, PGlite tests and three days to launch make that the buildable choice. The cost (no database safety net) is accepted and contained: only `server/db/` writes marketplace rows, and every leak rule has a test.

## Cross check (29 Nov 2026)

A read only review on a second model found 22 gaps in the first draft. You chose to apply every recommended fix. The ones that changed behaviour:
- Admin rights came from an email that Sera never verifies; now they need `email_verified_at`, set only by Google sign in. The legacy age exemption and the Sera report link need it too.
- A hidden admin suggestion could block a candidate from applying and leak its id; now the candidate's apply takes that row over (`candidate_applied_at`).
- "From submitted to employer on" also matched applications rejected before reaching the employer; now `submitted_to_employer_at` decides.
- An override could open an opportunity under a suspended employer; overrides now skip only the map, never the safety rules, and a row lock closes the race with the suspension cascade.
- Erasure could not reach free text in the append only tables; one narrow `SECURITY DEFINER` function now redacts it.
- A cancelled engagement could never be redone; uniqueness now applies to engagements that are not cancelled.
- Intro requests now need an opportunity; employers get a limited browse view; withdrawn consent (including a guardian's) makes a person not *matchable*; a crashed assessment no longer blocks a person; phones are stored only after verification.
The rest named missing repositories, sources and test slices; all are in [index.md](index.md).

A second cross check the same day, on the sign in design (call 21), found that Sera's login does not tie its OTP to the typed number, so a Sera phone match proved nothing; proof from Sera is now its own Google `emailVerified`, and the Sera login fix is a separate follow up. It also named the session time unit, what each sign in path writes, the Google edge cases, a row lock in place of conditional updates, and the error constructors; you chose to apply every fix, and to require a Google session for owner actions only, so a recycled or SIM swapped number cannot grant or revoke admin.

## References

**Project sources**
- `docs/scope/marketplace.md`: feature 14's intent and "done when", and the rows for features 15 to 38 that set the tables' needs.
- `docs/New features till 30/YZI_Works_Product_Team_Phase_1_Phase_2_Plan.pdf`: the ten engagement types, masking, humans decide.
- [Spec 0005](../0005-marketplace-data-store/index.md): table rules, roles, PGlite harness, error mapping.
- `server/store.js` and `src/shared/seraSession.js`: Sera keys by email; sessions have no creation time (call 7).
- `.claude/skills/prisma-upgrade-v7/references/schema-changes.md`: the `partialIndexes` preview (considered, then dropped for hand written SQL after the cross check); Prisma 7.10.1 installed.
- `AGENTS.md`: Sera accepts a typed, unverified email, which is why admin rights and the legacy exemption need `email_verified_at`.
- `server/index.js` (Sera login): a typed email reopens an interview only from the WhatsApp number that took it; call 21 uses the same idea, but with the number check of `/api/sera/phone-login` (`msg91NumberMatches`), which `/api/sera/login` lacks. Sera sessions keep `emailVerified` (true only after Google), which `emailProven` reads.
- `server/db/users.js` and `server/db/viewer.js` as built for slice 1: `upsertOnSignIn` handed a typed sign in whatever row had that email, the gap call 21 closes.
- Your answers in the design interview on 29 Nov 2026, and the independent cross check of the same day (22 findings, all applied with your OK; see *Cross check* below).

**Practices and standards**
- Design the data model first; expand then contract migrations.
- Append only audit log for status, access and payment changes.
- Deny by default, check access on the server for every read.
- Optimistic concurrency with a version column.
- Data minimisation and purpose based consent; personal values kept out of logs.
- Uniqueness as a database constraint, not a check before insert.

**Links** (web verified 29 Nov 2026)
- [Clerk, account linking](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/account-linking): links by email assuming one owner per email, and asks for verification before linking an unverified account (call 21).
- [schema.org JobPosting](https://schema.org/JobPosting): the properties the opportunity fields follow.
- [Google Search Central, job posting structured data](https://developers.google.com/search/docs/appearance/structured-data/job-posting): required properties and the allowed `employmentType` values (call 15).
- [PostgreSQL 18, ALTER TYPE](https://www.postgresql.org/docs/18/sql-altertype.html): a value added inside a transaction cannot be used until it commits (call 1).
- [Prisma, transactions (optimistic concurrency control)](https://www.prisma.io/docs/orm/prisma-client/queries/transactions?view=full): the version field pattern (call 11).
- India's Digital Personal Data Protection Act 2023 (section 9, children) and DPDP Rules 2025: not verified, the official sites refused the fetch; check the gazette text before feature 21.
