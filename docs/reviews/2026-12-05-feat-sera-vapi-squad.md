# Review, feat/sera-vapi-squad, 2026-12-05

**Reviewed by**: Claude Sonnet 5.5 (claude-sonnet-5-5) (author on Claude Opus 5.5)
**Scope**: 145 files, branch vs base (narrowed to commits d44526e and 0c9c911, base 49cac3b; specs 0008, 0009, 0010)
**Verdict**: Changes requested

## Summary
The change builds the candidate side, requirement intake with AI JD drafting, HR job management and the 5 December live gap fixes. Server authorization and personal data handling are careful and well tested, and both majors from the 29 November review are fixed in code with tests. The headline issues are internal security notes already pushed to the public repository, an intake save that fails on ordinary AI drafts, and an HR job page that silently shows only the first 20 applicants. No API keys, tokens, private keys, real candidate data or personal email addresses were found by the pattern scan of the two commits.

## Major

### 🟠 Live system security notes are in the public repository, `docs/specs/0004-bigrock-migration-verification/rationale.md:14`
**Problem**: `rationale.md` (lines 9 to 18) and `index.md` (lines 28, 32, 81) record weaknesses of the running system that were open when written, together with production server addresses, internal service ports and the state of the old host. `docs/scope/hardening.md:121` still shows the most serious of these fixes as not done. The branch is already on `origin`. The details are deliberately not repeated here, because this file may be committed too.
**Why it matters**: Anyone can read where to attack and what is weak. Deleting the files in a new commit does not remove them from history. Whether each weakness is still open was not checked (no server access in this review). If the login signing one is still open, treat this as a blocker.
**Suggested fix**: First confirm on the server that every weakness listed is closed, and close any that is not. Then move these documents (and `ops/postgres/RUNBOOK.md`, which maps the server layout) to a private place, and either make the repository private or rewrite the branch history. Consider the content already disclosed.

### 🟠 Saving an intake draft fails when the AI finds more than 5 new skills or a skill with punctuation, `src/pages/HrJobEdit.jsx:213`
**Problem**: The editor preselects every unmatched AI skill (the schema allows 15, `netlify/lib/marketplace/jdDraft.js:184` and `:283`). The server refuses more than 5 new names in all (`server/db/tags.js:108-111`) and refuses labels containing characters such as `/ + # ( )` (`jdDraft.js:296-301`). Nothing filters the draft against either rule. HR sees "Please check: new_tags." or "Please check: new_skills.", because `FIELD_NAMES` (`HrJobEdit.jsx:147`) has no entry for them. Reproduced against the local test database: a draft with 6 new skills, one with "C++" and one with "MS Office/Excel" were all refused.
**Why it matters**: No skills are seeded, so most skills in a real JD are new. The main flow of spec 0009 ends in an error HR cannot understand. The cap also counts the city together with the skills, while spec 0010 decision 2 allows one new city plus up to 5 new skills, so a candidate with 5 new skills and a new city is refused too.
**Suggested fix**: Drop or clean labels that fail the label rule before offering them, preselect only up to the cap and show the count, count the city separately from the 5 skills, and add readable messages for both error fields. Add tests for a draft with many and with punctuated skills.

### 🟠 The HR job page shows only the first 20 applicants and says that is all, `src/pages/HrJobEdit.jsx:169`
**Problem**: `listApplicants` accepts a cursor and the server returns `nextCursor` (`server/db/jobs.js`, `listApplicantsForHr`, page size 20), but `Applicants` ignores it. There is no "Load more", and the heading count (`:175`) is the length of the first page.
**Why it matters**: The list is newest first, so on a popular job the people who have waited longest disappear and HR believes 20 people applied. `/hr/applications` is a workaround only if HR knows to go there.
**Suggested fix**: Keep `nextCursor`, add a "Load more" button, and show "20+" (or a server total) while more pages exist.

## Minor

### 🟡 Collapsed applicant row keeps the old status after a change (seen in testing), `src/pages/HrApplications.jsx:35`
**Problem**: Confirmed. The badge reads `item.status` from the list. `ApplicantCard` reports the change only into the row's local `card` state (`:44`), and the parent `items` array is never updated. `:24` also keeps the cached card on reopen, and a row stays in a status filtered list it no longer belongs to.
**Why it matters**: HR sees the previous status until a reload and may think the change failed.
**Suggested fix**: Pass the updated applicant up to the parent and replace it in `items` (as `HrJobEdit.jsx:187` does), or at least derive the badge from `card?.status` when a card is loaded.

### 🟡 New pages keep the previous scroll position (seen in testing), `src/App.jsx:27`
**Problem**: Confirmed. The app uses declarative `BrowserRouter` with `Routes`, which never resets scroll, and no component does it on route change. `src/pages/Profile.jsx:207` navigates to `next` and returns before the `scrollTo` at `:209`. The same applies to every route change, including opening `/my-work` from a scrolled page.
**Why it matters**: Users land in the middle or at the bottom of the new page and can miss its heading and notices.
**Suggested fix**: Add one route level effect that scrolls to the top when the pathname changes, skipping back and forward navigation and hash links. Use `behavior: 'instant'`, because `src/index.css:61` makes scrolling smooth by default.

### 🟡 "Try again" on Find Work does nothing, `src/pages/Jobs.jsx:327`
**Problem**: It sets the same query again. The load effect depends on `[query, me?.id, setParams]` (`:203`), none of which changes, so no request is made.
**Why it matters**: Spec 0008 AC-6 requires a working retry after a failed load. Only a full reload recovers.
**Suggested fix**: Add a retry counter to the effect's dependencies, increase it on click and show the loading state.

### 🟡 Other actions on a form throw away unsaved edits, `src/pages/Profile.jsx:368`
**Problem**: Uploading or removing a résumé calls `load()` (`:151`), which rebuilds the whole form from the server. `CityPicker` keeps its own `typedText` (`src/components/marketplace/CityPicker.jsx:15`), so a typed new city stays on screen after the form value behind it was cleared, and the next save omits it. On the HR job page a status button also replaces the form with the server job (`src/pages/HrJobEdit.jsx:501`).
**Why it matters**: Typed work disappears without a warning, and the city field can show something that will not be saved. HR can publish the old text while believing the edits went with it.
**Suggested fix**: After a résumé change refresh only the résumé, readiness and version, keeping form fields. For status moves, either block them while the form has unsaved changes or ask first. Make the city picker follow its value when the form is replaced.

### 🟡 Job history shows raw ids for skill changes, `server/db/hrManage.js:54`
**Problem**: `skill_tag_ids` is in neither `TAG_FIELDS` nor the id collection at `:78`, so `readable` returns the arrays of UUIDs unchanged, and `JobHistory.jsx` has no label for the field. Reproduced locally by adding a skill to a job.
**Why it matters**: Spec 0009 AC-11 requires tag ids to be shown as labels.
**Suggested fix**: Collect the ids from both arrays, map them to labels, add a "Skills" field label, and cover it with a history test.

### 🟡 A malformed percent escape in a marketplace path is never answered, `server/marketplace.js:57`
**Problem**: `decodeURIComponent` runs in `match()`, which is called outside the `try`. For example `GET /api/marketplace/jobs/%E0%A4%A` rejects with `URIError`. The global `unhandledRejection` handler keeps the server up, but no response is sent. No sign in is needed.
**Why it matters**: Requests hang until a proxy or client gives up, they count as work in progress for graceful shutdown (so they can delay a deploy restart), and they add log noise. `server/index.js` already promises that a malformed URL is a 400.
**Suggested fix**: Catch the decode error and answer 400 or 404, or move matching inside the `try`. Add a router test.

### 🟡 `safeNext` lets a tab or newline turn a "same site" path into another site, `src/components/marketplace/useMe.js:29`
**Problem**: A value such as `/` followed by a tab and `/evil.example` passes the three prefix checks, and URL parsing strips the tab, giving `https://evil.example/`. The "Back" link on the profile page (`src/pages/Profile.jsx:394`) then leaves the site. The replace navigation on sign in would throw instead.
**Why it matters**: Spec 0008 AC-2 says never another site. It needs a crafted link and a click.
**Suggested fix**: Reject control characters and backslashes anywhere, or resolve the value with `new URL(value, window.location.origin)` and require the same origin. Test it.

### 🟡 City tags typed by any candidate are public at once, with no way to remove them, `server/db/publicTags.js:12`
**Problem**: A new city from a profile is created active and is returned by the unauthenticated tag list (without `scope=jobs`). New skills from candidates also become shared tags. No route renames, merges or deactivates a tag, and the city list is capped at 500.
**Why it matters**: Spam, offensive words or personal text can appear in other people's pickers, and enough junk can push real cities past the cap. The label rule limits the characters, not the meaning.
**Suggested fix**: Show candidate created tags only to their creator and HR until approved, or give HR a deactivate action. Limit new tags per account per day.

### 🟡 Internal planning documents are in the public repository, `docs/New features till 30/YZI_Works_Product_Team_Phase_1_Phase_2_Plan.pdf`
**Problem**: The committed PDF is a delivery plan from an internal meeting with team members' first names and roles, deadlines and links to reference preview apps. `docs/status/feature-status.pdf`, `docs/scope/*` and `docs/reviews/*` publish the roadmap and open defects.
**Why it matters**: None of it is needed to build the product, and open defect lists help an attacker.
**Suggested fix**: Remove the plan PDF (and the history copy, with the major above) and decide with the owner which of the other documents may be public.

### 🟡 Reusing an employer by name is silent and drops the typed contact details, `server/db/jobs.js:93`
**Problem**: When the name already exists, `findOrCreateEmployer` returns the existing employer and ignores `contact`. No note reaches HR.
**Why it matters**: Spec 0009 AC-6 asks for a note. HR believes the new contact person and phone were saved.
**Suggested fix**: Return the `created: false` fact in the save response and show a note that the existing employer was used and its contacts were not changed.

### 🟡 Erasure paths are not safe yet (latent, no live caller or route found for erasure), `server/db/resumes.js:109`
**Problem**: `deleteResumeForUser` only logs a failed storage delete and still sets `deletedAt`, so the object stays in R2 and is never retried. The job page applicant list (`server/db/jobs.js:397-402`) returns name, email and phone without checking `erasedAt`, unlike the application detail view.
**Why it matters**: When erasure is wired up, it can report success while personal data remains or is still shown.
**Suggested fix**: Set `deletedAt` only after a successful delete (or record a retry), and mask erased users in the list. Test both.

### 🟡 Hidden application rows remove jobs from a person's matches (latent), `server/db/signedInJobs.js:35`
**Problem**: The exclusion list takes every application that is not withdrawn, including rows the candidate never applied to and cannot see (admin suggested or employer requested).
**Why it matters**: A job would vanish from matches with no explanation once such rows are created. It can also hint that something happened behind the scenes.
**Suggested fix**: Also require `candidateAppliedAt` to be set.

### 🟡 The application forms were restyled without a recorded instruction, `src/components/EarlyBuildersForm.jsx:360`
**Problem**: `EarlyBuildersForm.jsx` and `EarlyPartnersForm.jsx` changed (class names only, as far as inspected). `AGENTS.md` says not to change them without explicit instruction, and specs 0008 to 0010 do not mention it.
**Why it matters**: These are live forms real applicants use, and the change rides along unrecorded.
**Suggested fix**: Confirm the owner asked for it and record that, and check both forms on a phone. Otherwise revert.

### 🟡 The hourly AI limit can be passed by parallel runs, `server/db/intake.js:30`
**Problem**: The per person count is read before the model call and the run is logged only after it (`:80`). Runs in flight are not counted.
**Why it matters**: With 3 runs allowed in flight, a person can exceed 30 an hour by up to 2. Small, but this is the cost control on a paid call.
**Suggested fix**: Reserve the run (write the log row, or count in flight runs per person) before calling the model.

## Nits
- ⚪ `src/pages/Profile.jsx:76`, both branches of the `cityTagId` ternary are the same.
- ⚪ `server/db/intake.js:78`, the logged model error text could carry a snippet of JD derived output; log the error class and status only.
- ⚪ `netlify/lib/marketplace/jdDraft.js:289`, the "may still hold contact details" warning is added last and can be dropped by the 12 note cap (`:221`); add it first.
- ⚪ `src/pages/HrApplications.jsx:24`, a row error is not cleared when reopening the row succeeds, so the old error stays above the card.
- ⚪ `src/pages/Jobs.jsx:205`, "Load more" can append results of the previous filter if the filter changes while it is loading.
- ⚪ `src/pages/Policies.jsx:47`, the "Draft for owner approval" comment is stale; 0008 `verify.md` records approval on 5 December.

## Strengths
- Both 29 November majors are fixed and pinned by tests: a typed email can no longer enter a verified account (`server/db/marketplaceModel.test.js`, typed sign in cases), and an employer reads a profile only through its own submitted application (`server/db/marketplaceRepos.test.js:585`).
- Authorization is layered: HR paths are refused at the router before any work, writes require a matching Origin and client header, candidate routes use only the viewer's own id, and projections deny by default.
- Résumé access goes only through an application with current consent and is logged before any bytes are sent.
- The AI path is HR only, rate limited, bounded in concurrency, uses a strict schema with `store:false`, and takes an injected model call so tests never spend money.
- Consent changes are made in one transaction, writes are versioned, and the public job view stays the single visibility rule.

## Test coverage
`node --test` on this machine: 477 tests, 476 pass, 1 skipped, 0 fail. `eslint .` reports no errors (2 existing style hook warnings in `PoweredBy.jsx`, one of them a copy under `.kilo/`). Server routes, repositories and pure modules are well covered, including the earlier review's two majors. Not covered: saving an intake draft with more than 5 or punctuated AI skills, history rows for skill changes, a malformed percent escape in a path, `safeNext` with control characters, a failed storage delete during erasure, parallel AI runs, and all page behaviour (stale badge, scroll position, "Try again", lost edits, applicant paging), for which the project has no UI test runner.
