# Epic: Work marketplace (23 Nov 2026 plan)

Part of the [YZI Works scope](index.md). YZI Works grows from a site with a paid AI interview into a platform that connects workers and businesses across full time, part time, internship, freelance, temporary, contract, project, task, shift and hyperlocal work. Guests browse real opportunities, candidates build a profile and apply, businesses submit requirements, and the YZI team matches people and tracks each engagement to completion. AI assists; people decide hiring, match approvals and payments.

Source: `docs/New features till 30/YZI_Works_Product_Team_Phase_1_Phase_2_Plan.pdf` (meeting 23 Nov, Phase 1 and Phase 2 both due 30 Nov, operations from 1 Dec) and the meeting minutes. Everything is built inside this repo (the Vite site in `src/` and the Node backend in `server/`). The existing Sera Interview stays a separate product and is not changed by this epic.

**Decisions already made (27 Nov):** one account for the marketplace and the Sera Interview (same Google or WhatsApp sign in; a Sera Interview report can show on the profile); employers sign themselves up and an admin approves them before they go live; engagement payments happen outside the site for the pilot and an admin records the status by hand (Razorpay stays on the Sera Interview only); the in profile Sera assessment is scored by one AI call per attempt, with a limit per person. (basis: your answers on 27 Nov; the plan's rule that humans stay in charge of hiring, approvals and payments)

## Foundations

### 13. Marketplace data store · in-progress
Decide where profiles, opportunities, applications, assessments and engagements live. Today the backend keeps JSON files, which suits Sera sessions but not records that many people search, filter and edit with permissions. (basis: the data model is the costliest thing to redo; your `server/AGENTS.md` file store)
**Done when:** the choice is recorded in a spec; data survives a restart and a deploy; it is included in the nightly backup and a restore has been tried; the Sera Interview store keeps working untouched.
spec [0005](../specs/0005-marketplace-data-store/index.md) · code in `server/db/`, `server/marketplace.js`, `prisma/`, `ops/postgres/`, `ops/r2-vault/`
- [x] Design it (spec): `/architect marketplace data store`
- [ ] Build it: `/develop marketplace data store`
  - [x] Local thread: Prisma 7 client proven in plain JS on Node 24, first migration, lazy client with 503 and cached health, PGlite test harness, lint and log rules (AC-9 to AC-11, AC-13)
  - [x] Postgres 18 provisioned on BigRock and proven over the real socket, deploy runs migrations as `yzimigrate`, runbook, marker, permission, outage and broken migration drills (AC-1 to AC-4, AC-9, AC-10)
  - [x] pgBackRest to R2 (WAL bucket lock, R2 has no versioning) proven by a first restore, timers, nightly `pg_dump` in `yzi-backup`, keys in the password manager (AC-5, AC-7, AC-8) (retired by the 28 Nov amendment, slice 5; the nightly `pg_dump` stays)
  - [x] Restore drill to a chosen second with evidence in `verify.md`, plus `yzi-health` checks (AC-6, AC-7, AC-12) (retired with pgBackRest by the 28 Nov amendment)
  - [x] Locked daily dump (AC-5 amended 28 Nov, 24 hour target; spec tasks 17 to 19): upload token scoped to `yzi-pg-backup`, `dumps/` lock and lifecycle rules, `age` keys in the password manager; the nightly dump encrypted and uploaded create only; restore drill from a dump with evidence in `verify.md` (AC-5 to AC-8)
  - [ ] Watch and retire (spec tasks 20, 21): dump health checks in `yzi-health`; `archive_mode` off, then the old account wide token deleted; pgBackRest, the vault Worker and bucket `yzi-pg-vault` and `ops/r2-vault/` removed; runbook rewritten (AC-5, AC-12)
- [ ] Verify it: `/check verify marketplace data store`
- [ ] Test it: `/test marketplace data store`
- [ ] Review it (fresh model): `/check review marketplace data store`
- [ ] Document it: `/document marketplace data store`

### 14. Marketplace data model · in-progress
The core records and how they relate: people and their roles, candidate profiles, employer organisations, opportunities, the shared tag list (engagement types, skills, locations), applications, assessments, engagements and their status history.
**Done when:** every later feature in this file can be built without a breaking change to the records; the tag list covers all ten engagement types from the plan; every status change keeps who, when and from what.
spec [0006](../specs/0006-marketplace-data-model/index.md) · code in `prisma/`, `server/db/`, `netlify/lib/marketplace/`, `scripts/mark-legacy-sera-users.mjs`
- [x] Design it (spec): `/architect marketplace data model`
- [ ] Build it: `/develop marketplace data model` (each slice lands with the feature that first needs its tables)
  - [x] Slice 1, core thread with features 15 and 17: test roles, `marketplace_core` migration, shared modules and repositories, legacy Sera snapshot, server run (AC-1 to AC-5, AC-7 to AC-13, AC-16 to AC-18)
  - [x] Slice 1 follow on, before feature 15's sign in routes: one account per email across Google, WhatsApp and typed email, `sessions_revoked_at`, Google only owner actions, Sera proof by `emailVerified` (AC-3, AC-4, AC-17, AC-20; spec tasks 7a, 7b)
  - [ ] Slice 2, with features 21 and 22: profile details, starter tags, guardian consent, erasure and view audit (AC-4, AC-12 to AC-15)
  - [ ] Slice 3, with feature 28: assessment attempts (AC-12, AC-19)
  - [ ] Slice 4, with features 35 to 37: engagements, notes, erasure blocking (AC-6, AC-8, AC-12, AC-14)
  - [ ] Slice 5, with the first distance search: PostGIS location columns (AC-1)
- [ ] Verify it: `/check verify marketplace data model`
- [ ] Test it: `/test marketplace data model`
- [x] Review it (fresh model): `/check review marketplace data model`
- [ ] Document it: `/document marketplace data model`

### 39. Jira YW-4: HR jobs, bulk import, visibility and gated apply · in-progress
Anurag's Jira epic YW-4 (stories YW-1, YW-2, YW-3), first priority (owner, 29 Nov; where Jira and the scope disagree, Jira wins). An HR role bulk imports jobs from CSV or Excel (converted to CSV in the browser) with partial success and a stored error log, edits jobs and switches Active, Visible and Masked; the public board at `/jobs` hides, greys out ("Oops, you just missed this opportunity.") or masks (`********` for guests, enforced in a database view) by those flags; Apply needs sign in. Also builds the marketplace sign in session and the HR role. (from spec 0007)
**Done when:** the YW-1, YW-2 and YW-3 QA steps pass on the live site with evidence in spec 0007's `verify.md`, and Anurag accepts the three cards.
spec [0007](../specs/0007-hr-jobs-visibility/index.md) · code in `prisma/migrations/2026113000*`, `server/marketplace.js`, `server/marketplace/`, `server/db/jobs.js`, `server/db/jobImports.js`, `server/db/publicJobs.js`, `netlify/lib/marketplace/`, `src/pages/Jobs.jsx`, `src/pages/JobDetail.jsx`, `src/pages/SignIn.jsx`, `src/pages/Hr*.jsx`, `src/components/marketplace/`, `src/services/`, `src/utils/xlsxToCsv.js`
- [x] Design it (spec): `/architect jira yw-4 hr jobs`
- [ ] Build it: `/develop jira yw-4 hr jobs`
  - [ ] Slice A, the live thread: migrations, sign in and session, HR role, CSV import, public board, apply, HR list, team page, Apache rule and deploy (AC-1 to AC-6, AC-8, AC-10, AC-12 to AC-23) · built and checked locally on 29 Nov (tests, Chrome); the server secret, the Apache rule and the deploy are still to do
  - [x] Slice B, YW-1 complete: Excel to CSV in the browser, import log page and download (AC-8, AC-9, AC-24)
  - [x] Slice C, YW-2 complete: full job edit page with applicants (AC-10, AC-11, AC-21)
  - [ ] Slice D, YW-3 hardening: payload security suite, concurrent import check, live QA evidence (AC-4, AC-7, AC-12 to AC-19) · payload suite done in `server/db/hrJobs.test.js` and `server/marketplace/routes.test.js`; the concurrent import check on the server's Postgres and the live QA remain
- [ ] Verify it: `/check verify jira yw-4 hr jobs`
- [ ] Test it: `/test jira yw-4 hr jobs`
- [ ] Review it (fresh model): `/check review jira yw-4 hr jobs`
- [ ] Document it: `/document jira yw-4 hr jobs`

### 15. Accounts and roles · in-progress
One account per person, shared with the Sera Interview, with roles: guest, candidate, employer (pending or approved) and admin. Every marketplace endpoint checks the role on the server. (basis: check permissions on the server on every request, deny by default)
**Done when:** a candidate signs in with Google or WhatsApp OTP and is the same person the Sera Interview knows; a candidate cannot read another candidate's data or any admin endpoint; a pending employer sees only a waiting screen; admins are a server side list; each case is a test.
spec [0007](../specs/0007-hr-jobs-visibility/index.md) (sign in, session, HR role)
- [x] Design it (spec): `/architect accounts and roles`
- [ ] Build it: sign in, the session cookie and the HR role are built under feature 39; the employer roles (pending, approved) come with feature 30

### 16. Navigation and page shells · in-progress
The new site navigation from the plan (Find Work, Match with Sera, For Businesses, My Applications or My Work, My Profile) and empty page shells for each, in the current look, light and dark, built after a look at the two reference sites.
**Done when:** the new navigation shows on every page on desktop and phone, signed in items appear only when signed in, the current Home, About, Application Process and Meet Sera pages still work, and the reference screens are noted in the spec.
spec [0008](../specs/0008-candidate-side/index.md) (candidate side umbrella with 16, 18, 21 to 24) · code in `src/pages/{Profile,MyWork,Jobs}.jsx`, `server/db/{candidateProfile,signedInJobs,resumes,hrApplications}.js`, `server/marketplace/candidateRoutes.js`
- [x] Design it (spec): `/architect navigation and page shells`
- [x] Build it: /develop candidate side
  - [x] Shared nav items in Navbar and the jobs pages, My Work and avatar menu (AC-1)
  - [x] Sign in lands on /my-work (AC-2)
- [x] Verify it: /check verify candidate side
- [x] Test it: /test candidate side (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review candidate side
- [ ] Document it: /document candidate side

## Slice 1: Core loop (plan Phase 1)

### 17. Core loop: post, browse, apply, review · in-progress
The first thin real thread through every layer: an admin creates one opportunity with a few fields, a guest sees it in a public list and opens it, signs in to apply, and the admin sees the application. No filters, masking, profiles or dashboards yet; later slices thicken each step.
**Done when:** on the live site an opportunity created by an admin appears publicly, a guest who taps apply is sent to sign in and comes back, the application is stored and listed in admin with the candidate and time, and applying twice does not make two applications.
spec [0007](../specs/0007-hr-jobs-visibility/index.md)
- [x] Design it (spec): `/architect core loop post browse apply review`
- [ ] Build it: built as slice A of feature 39 (HR posts or imports, guest browses, signs in, applies, HR sees the applicant)

## Slice 2: Find Work (plan Phase 1)

### 18. Search and filters · in-progress
Guests and candidates narrow real opportunities by keyword, engagement type, location, skills, pay and start date.
**Done when:** filters combine, the page address reflects them so a link can be shared, empty and error states show, and only open opportunities appear.
spec [0008](../specs/0008-candidate-side/index.md) (candidate side umbrella with 16, 18, 21 to 24) · code in `src/pages/{Profile,MyWork,Jobs}.jsx`, `server/db/{candidateProfile,signedInJobs,resumes,hrApplications}.js`, `server/marketplace/candidateRoutes.js`
- [x] Design it (spec): `/architect search and filters`
- [x] Build it: /develop candidate side
  - [x] Filter parser and view columns (AC-3 to AC-6)
  - [x] Guest and verified signed in query paths, position only cursors (AC-3, AC-4)
  - [x] Find Work filter bar bound to the address (AC-3, AC-6)
- [ ] Verify it: /check verify candidate side
- [x] Test it: /test candidate side (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review candidate side
- [ ] Document it: /document candidate side

### 19. Employer name masking · in-progress
Per job Masked flag (Jira YW-3, which replaced the per employer design on 29 Nov): a masked job shows its company as `********` to anyone not signed in, enforced in a database view; signed in users see the real name.
**Done when:** for a masked job the real name never appears on the page, in the page source or in any API answer to a guest (title, description and slug included); HR can flip the flag; the change shows at once.
spec [0007](../specs/0007-hr-jobs-visibility/index.md)
- [x] Design it (spec): `/architect employer name masking`
- [ ] Build it: built under feature 39 (AC-16 to AC-18)

### 20. SEO for opportunity pages · needs a decision
Each public opportunity has its own address that search engines can read, with a title, description, sharing card, job posting structured data and a sitemap. The site renders in the browser today, so how search engines see these pages is the decision. (basis: Google reads JobPosting data on single job pages; how Google renders script built pages)
**Done when:** each opportunity page has its own title and description, passes the search engine's rich result test, appears in the sitemap, and masked employers stay masked in all of it.
- [ ] Design it (spec): `/architect seo for opportunity pages`

## Slice 3: Candidates (plan Phase 1)

### 21. Privacy and consent update · in-progress
Update the privacy terms for profiles, assessments and sharing with employers, and ask for a clear consent at profile creation, with a way to withdraw it. The owner approves the wording. (basis: India's personal data law asks for clear, specific consent)
**Done when:** a profile cannot be saved without the consent tick, the time and policy version of each consent is stored, a candidate can withdraw and is then hidden from matching, and the owner has approved the text.
spec [0008](../specs/0008-candidate-side/index.md) (candidate side umbrella with 16, 18, 21 to 24) · code in `src/pages/{Profile,MyWork,Jobs}.jsx`, `server/db/{candidateProfile,signedInJobs,resumes,hrApplications}.js`, `server/marketplace/candidateRoutes.js`
- [x] Design it (spec): `/architect privacy and consent update`
- [x] Build it: /develop candidate side
  - [x] Versioned profile consent, swap and withdraw (AC-7, AC-8)
  - [x] Privacy block on /profile (AC-8)
  - [x] Terms "Your profile" section, owner approval (AC-9)
- [x] Verify it: /check verify candidate side
- [x] Test it: /test candidate side (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review candidate side
- [ ] Document it: /document candidate side

### 22. Candidate profile and work preferences · in-progress
A candidate fills in and edits their details, skills, location, availability and the kinds of work they want (all ten engagement types). The résumé upload reuses what the Sera flow already has.
**Done when:** a candidate can create, edit and see their profile; preferences use the shared tag list from feature 14; required fields and bad input show clear messages; the data persists and is visible to admins.
spec [0008](../specs/0008-candidate-side/index.md) (candidate side umbrella with 16, 18, 21 to 24) · code in `src/pages/{Profile,MyWork,Jobs}.jsx`, `server/db/{candidateProfile,signedInJobs,resumes,hrApplications}.js`, `server/marketplace/candidateRoutes.js`
- [x] Design it (spec): `/architect candidate profile and work preferences`
- [x] Build it: /develop candidate side
  - [x] profile_tags migration, profile rules, save and read API (AC-10, AC-11)
  - [x] /profile page and profile first apply (AC-10, AC-13)
  - [x] Résumé upload, download and HR view (AC-12, AC-19)
- [x] Verify it: /check verify candidate side
- [x] Test it: /test candidate side (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review candidate side
- [ ] Document it: /document candidate side

### 23. Relevant opportunities · in-progress
A signed in candidate sees opportunities that fit their preferences, location and skills first, so they are not shown work that does not fit. Simple, explainable rules; no AI needed for launch.
**Done when:** two candidates with different preferences see different lists, a closed opportunity never shows, the reason for a match can be shown ("matches: part time, Pune"), and a candidate with no matches sees a helpful empty state.
spec [0008](../specs/0008-candidate-side/index.md) (candidate side umbrella with 16, 18, 21 to 24) · code in `src/pages/{Profile,MyWork,Jobs}.jsx`, `server/db/{candidateProfile,signedInJobs,resumes,hrApplications}.js`, `server/marketplace/candidateRoutes.js`
- [x] Design it (spec): `/architect relevant opportunities`
- [x] Build it: /develop candidate side
  - [x] SQL match rule, score and reasons (AC-14)
  - [x] me/matches states and Matches for me switch (AC-15, AC-16)
- [x] Verify it: /check verify candidate side
- [x] Test it: /test candidate side (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review candidate side
- [ ] Document it: /document candidate side

### 24. Candidate dashboard (My Work) · in-progress
The page a candidate lands on after sign in: their name and profile summary, the entry to the quick Sera assessment, relevant opportunities, and their applications and assignments with status.
**Done when:** each block shows real data for the signed in candidate only, statuses match what admins set, and the page works on a phone.
spec [0008](../specs/0008-candidate-side/index.md) (candidate side umbrella with 16, 18, 21 to 24) · code in `src/pages/{Profile,MyWork,Jobs}.jsx`, `server/db/{candidateProfile,signedInJobs,resumes,hrApplications}.js`, `server/marketplace/candidateRoutes.js`
- [x] Design it (spec): `/architect candidate dashboard`
- [x] Build it: /develop candidate side
  - [x] My applications with labels (AC-17)
  - [x] HR status menu and applicant profile card (AC-18, AC-19)
  - [x] /my-work page with summary, Sera block and Jobs for you (AC-17)
- [x] Verify it: /check verify candidate side
- [x] Test it: /test candidate side (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review candidate side
- [ ] Document it: /document candidate side

## Slice 4: Admin and requirement intake (plan Phase 1)

### 25. Requirement intake with JD upload · in-progress
An admin route to capture an employer requirement: upload a JD file or type it, then turn it into a structured opportunity (engagement type, location, duration, pay, start date, skills, availability, status). Whether AI drafts the fields from the JD is part of the decision. (basis: validate uploaded files by real type and size; treat document text sent to an AI as untrusted)
**Done when:** an admin can upload a PDF or Word JD or type one, review and correct the fields, and save a draft opportunity linked to its employer and JD file; a wrong file type or a too large file is refused with a clear message.
spec [0009](../specs/0009-requirement-intake-job-management/index.md) (intake and job management, with 26) · code in `src/pages/{HrIntake,HrApplications,HrJobs,HrJobEdit}.jsx`, `src/components/marketplace/{EmployerPicker,JobStatusBar,JobHistory}.jsx`, `server/db/{intake,hrManage}.js`, `server/marketplace/hrRoutes.js`, `netlify/lib/marketplace/jdDraft.js`
- [x] Design it (spec): `/architect requirement intake with jd upload`
- [x] Build it: /develop intake and job management
  - [x] JD file checks, AI draft through OpenAI, clean up (AC-1 to AC-5, AC-9)
  - [x] Drafts with employer and JD, publish and discard (AC-6 to AC-8)
  - [x] /hr/intake page (AC-1 to AC-8)
- [x] Verify it: /check verify intake and job management (4 Dec, local; live run owed after deploy)
- [x] Test it: /test intake and job management (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review intake and job management
- [ ] Document it: /document intake and job management

### 26. Admin opportunity management · in-progress
Admins create, edit and change the status of opportunities (draft, open, paused, filled, closed), see the applications on each, and step in when a workflow is stuck.
**Done when:** only admins can reach it; every change is stored with who and when; a closed or paused opportunity disappears from public lists at once; admins can search and filter opportunities and applications.
Note (29 Nov): HR create, edit, flags and search are built under feature 39 (spec 0007). Per Jira YW-3, closed, paused and filled jobs now stay public as expired (greyed) unless Visible is off; this feature still owns status moves and must keep spec 0007's call 3 side effects.
spec [0009](../specs/0009-requirement-intake-job-management/index.md) (intake and job management, with 26) · code in `src/pages/{HrIntake,HrApplications,HrJobs,HrJobEdit}.jsx`, `src/components/marketplace/{EmployerPicker,JobStatusBar,JobHistory}.jsx`, `server/db/{intake,hrManage}.js`, `server/marketplace/hrRoutes.js`, `netlify/lib/marketplace/jdDraft.js`
- [x] Design it (spec): `/architect admin opportunity management`
- [x] Build it: /develop intake and job management
  - [x] Status moves with reasons, HR as admin for jobs (AC-10, AC-14)
  - [x] History panel (AC-11)
  - [x] Applications list with filters and search (AC-12)
  - [x] Needs attention panel (AC-13)
- [x] Verify it: /check verify intake and job management (4 Dec, local; live run owed after deploy)
- [x] Test it: /test intake and job management (4 Dec, 468 tests, 0 failed)
- [x] Review it (fresh model): /check review intake and job management
- [ ] Document it: /document intake and job management

### 40. Locations by PIN code and HR lists · in-progress
A location is given as other Indian sites ask for it: a PIN code fills State and City, or the person picks State then City from the government town list. HR gets one screen to fix and merge cities and skills, and only HR can search a masked employer by its real name. (basis: your 5 Dec answers; replaces the typed cities assumed in spec 0010)
**Done when:** a candidate or HR can set a location from a PIN or from State and City, no typed city can be created, on site and hybrid jobs cannot go Visible without a matching PIN, HR can rename, switch off and merge entries, and only HR finds a masked job by its real company name.
spec [0011](../specs/0011-pin-state-city-tag-lists/index.md)
- [x] Design it (spec): `/architect locations by pin code and hr lists`
- [ ] Build it: /develop locations by pin code and hr lists
  - [ ] Real company name search for HR only (AC-13)
  - [ ] Government PIN and town data with shared name matching (AC-1)
  - [ ] PIN, State and City on the profile and job forms, CSV and Add from JD (AC-2 to AC-8)
  - [ ] HR Lists screen with merge and skill approval (AC-9 to AC-12)
  - [ ] Data credit, consent text and kept behaviour checks (AC-8, AC-14)
- [ ] Verify it: /check verify locations by pin code and hr lists
- [ ] Test it: /test locations by pin code and hr lists
- [ ] Review it (fresh model): /check review locations by pin code and hr lists
- [ ] Document it: /document locations by pin code and hr lists

### 27. Payment records in admin
Show Sera Interview payments (success, failure, webhook outcome, whether the interview was used) in the admin area, read from the orders the backend already keeps. Proving the payment flow itself is hardening row 8.
**Done when:** an admin sees each order with its status, amount, time and linked interview; a failed payment shows as failed; no card or secret data is shown; non admins cannot reach it.
- [ ] Build it: `/develop payment records in admin`

## Slice 5: Quick Sera assessment (plan Phase 1 and 2)

### 28. Candidate quick assessment · needs a decision
A short (about 1 to 2 minutes), non voice assessment inside the candidate profile, separate from the Sera Interview. A few questions, one AI call scores it and writes improvement tips, with a limit on attempts to control cost. (basis: your 27 Nov answer; treat the candidate's typed answers sent to an AI as untrusted)
**Done when:** a signed in candidate completes it in about two minutes, sees a score and tips, the result is saved to their profile, the attempt limit holds even with a double click, and a failed AI call leaves a clear message and no lost attempt.
- [ ] Design it (spec): `/architect candidate quick assessment`

### 29. Assessment review and history
Candidates can look back at their past quick assessment results and tips, and admins can see them while matching. Builds on the records from feature 28.
**Done when:** every attempt is kept with its date and score, the owner and admins can read it, nobody else can, and the history survives a restart.
- [ ] Build it: `/develop assessment review and history`

## Slice 6: Employers (plan Phase 2)

### 30. Employer sign up and approval · needs a decision
A business signs up with its company details and its choice about showing its name publicly; an admin approves or rejects it before it can do anything else.
**Done when:** a new employer lands in a pending state, an admin approves or rejects with a reason, an approved employer gets in, a rejected or pending one cannot see candidates or submit live requirements, and each step is stored with who and when.
- [ ] Design it (spec): `/architect employer sign up and approval`

### 31. Employer dashboard · needs a decision
An approved employer sees its requirements and their status, its ongoing assignments, and can submit a new requirement, which lands in the admin intake from feature 25 for review.
**Done when:** an employer sees only its own requirements and assignments, a new requirement reaches admin as pending review and does not go public by itself, and statuses match what admins set.
- [ ] Design it (spec): `/architect employer dashboard`

### 32. Employer quick assessment · needs a decision
The employer version of the quick Sera assessment (requirement and hiring readiness), with its own questions and logic, saved to the employer's profile. The plan lists it in Phase 1, but it needs employer accounts (feature 30), so it sits here.
**Done when:** the employer and candidate assessments are clearly different, each result is saved to the right profile, the employer sees a score and guidance, and the attempt limit holds.
- [ ] Design it (spec): `/architect employer quick assessment`

### 33. Talent browsing for employers · needs a decision
"Basic talent browsing where appropriate": approved employers see a limited, privacy safe view of candidates (for example skills, level and availability without contact details) and can ask YZI for an introduction.
**Done when:** only approved employers can browse, no contact details or résumés leak, only candidates who consented appear, and every introduction request reaches admin.
- [ ] Design it (spec): `/architect talent browsing for employers`

## Slice 7: Matching and fulfillment (plan Phase 2)

### 34. Candidate availability upkeep
Keep availability (from the profile in feature 22) current: candidates update it in one tap, it shows when it was last updated, and operations can filter by it while matching.
**Done when:** a candidate can change availability from the dashboard, admins can filter candidates by availability and by how fresh it is, and the change is stored with its time.
- [ ] Build it: `/develop candidate availability upkeep`

### 35. Matching and shortlisting · needs a decision
For each opportunity, admins see suggested candidates (by tags, assessment score and availability), shortlist them by hand, and record why. AI may help rank; a person always decides.
**Done when:** an admin can open an opportunity, see a ranked list with the reason for each suggestion, shortlist or remove candidates, and the shortlist and its history persist; no candidate who withdrew consent appears.
- [ ] Design it (spec): `/architect matching and shortlisting`

### 36. Engagement status tracking · needs a decision
Track each engagement through interview, assignment, acceptance, in progress, completion and payment status (recorded by hand), with full history, shown to the candidate, the employer and admins as each is allowed. (basis: keep an audit trail of who changed what and when)
**Done when:** every status change keeps who, when and the old value; candidates and employers see only their own engagements; payment status can be set only by admins; an engagement can be followed from application to paid.
- [ ] Design it (spec): `/architect engagement status tracking`

### 37. Admin coordination tools · needs a decision
Everything the team needs to run the pilot by hand: an owner per opportunity and engagement, internal notes, a single activity log, and the ability to override a stuck status, without losing history.
**Done when:** each record shows its owner and notes, the activity log shows every change across the marketplace with who and when, overrides are logged with a reason, and nothing an admin does deletes history.
- [ ] Design it (spec): `/architect admin coordination tools`

## Slice 8: Launch measurement

### 38. Usage tracking · needs a decision
Count visits, sign ups, profiles completed, applications, requirements submitted and assessments taken, so the team can see whether launch works. Respects the consent from feature 21.
**Done when:** the team can see these counts per day, no personal data or résumé text is sent to a tracking service, and tracking follows the privacy terms.
- [ ] Design it (spec): `/architect usage tracking`

## Deferred
Out of scope for 30 Nov, kept so the plan stays honest.
- **Email and WhatsApp notifications** for application and status changes · needs a decision (not picked for this slice on 27 Nov)
- **Online employer payments** through Razorpay (fees for posting or placement) · needs a decision · GA
- **Micro drills, referral rewards, campus leaderboards, peer to peer interviews, advanced employer analytics, fully automated workforce orchestration**: deferred by the 23 Nov plan
- **Server OS and Postgres upgrades** (from spec 0005): Ubuntu 22.04 standard support ends in April 2027; plan the OS upgrade, then Postgres 19 once its extensions and pgBackRest support it
- **Retention rule for idle accounts** · needs a decision (from spec 0006): anonymise after a set time idle; `users.last_active_at` is already recorded
- **Removing the AI generated mock jobs**: they are not in this repo (likely the `yzi-web` app or the reference prototypes); retire them once feature 17 shows real opportunities

## References

**Project sources**
- `docs/New features till 30/YZI_Works_Product_Team_Phase_1_Phase_2_Plan.pdf` and the 23 Nov meeting minutes: features, acceptance checks, deferred list, definition of done.
- Reference screens: candidate and employer profiles at `ai-search-beta.preview.emergentagent.com`, the in profile assessment at `skillzone-auth.preview.emergentagent.com/sera/employer`.
- `AGENTS.md`, `server/AGENTS.md`, `netlify/lib/AGENTS.md`: the stack, the file store, the Sera login and cost rules this epic builds on.
- Your answers on 27 Nov 2026 (accounts, employers, payments, assessment scoring, extras, workflow).

**Practices and standards**
- Tracer bullets: one thin real thread first, then thicken. Foundations before features. The data model is the costliest thing to redo. Check permissions on the server for every request. Validate uploads by real type and size. Treat text sent to an AI as untrusted. Keep an audit trail of status changes. Ask for clear, recorded consent for personal data.

**Links** (web verified on 27 Nov 2026, except where noted)
- [Google Search Central, Job posting structured data](https://developers.google.com/search/docs/appearance/structured-data/job-posting): JobPosting markup belongs on single job pages, not on list pages (feature 20).
- [Google Search Central, JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics): how Google renders and indexes pages built by script (feature 20).
- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): check permissions on every request, on the server (feature 15).
- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html): check the real file type, limit size, store outside the web root (feature 25).
- [OWASP LLM01:2025 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/): user text can change what an AI does (features 25 and 28).
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html): log permission failures and privilege changes; partly supports the audit trail point (features 36 and 37).
- [India, Digital Personal Data Protection Act 2023 (MeitY copy)](https://www.meity.gov.in/static/uploads/2024/02/Digital-Personal-Data-Protection-Act-2023-1.pdf) (not verified: the site refused the fetch, so check the consent rules yourself before feature 21).
