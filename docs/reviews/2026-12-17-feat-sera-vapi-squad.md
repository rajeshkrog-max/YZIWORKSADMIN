# Review, feat/sera-vapi-squad, 2026-12-17

**Reviewed by**: claude-opus-5-5 (author on another session; fresh reviewer, did not write the change)
**Scope**: 56 files (33 changed or deleted, 23 new; 31 of them images), uncommitted
**Verdict**: Approve with nits

## Summary
The change does what it says. The profile page gets a back link. Banners and slides move to .webp, and the four form pictures are made smaller in place. The main Navbar now underlines the current page. The Terms back link returns to the page the person came from. "Not given" becomes "Not applicable". The résumé file name is now stored in `files.original_name`. For Businesses asks a WhatsApp-only account to continue with Google before showing the form. Every works@ address is now support@. The server code is small and careful: the name is a registered personal field, it is cleared whenever the file is deleted, and the server cleans it. I found no blockers or majors. What is left: some new logic has no test, a visual check of the re-coloured form pictures, and two things to settle before shipping (the untracked files, and whether the support@ mailbox exists).

## Minor

### 🟡 The upload header path and the new `me.emailVerified` field have no test, `server/marketplace/candidateRoutes.js:140`, `server/marketplace/routes.js:63`
**Problem**: `candidateSide.test.js` tests `cleanFileName` and `uploadResume({ fileName })` directly. Nothing sends a PUT to `/api/marketplace/me/resume` with an `X-File-Name` header. So the percent decoding, the `decodedHeader` fallback on bad encoding, and the header name itself are unchecked. Nothing asserts `emailVerified` in the `/me` or sign in answers either, and both `Business.jsx:151` and `SignIn.jsx:74` depend on it. That includes a demo account, which must come back `false`.
**Why it matters**: if the header name or the encoding drifts between `profileService.js` and the route, names silently stop being saved, and every test still passes. If `emailVerified` disappears from `meOf`, the `=== false` checks quietly fall back to showing the form. That is safe, because the server still refuses, but feature 20 would be lost without anyone noticing.
**Suggested fix**: add one route test that uploads with `X-File-Name: Ravi%20CV.pdf`, then with `%E0%A4` (bad encoding, so no name stored), and reads the name back from the profile. Add one assertion that `/api/marketplace/me` answers `emailVerified: false` after a WhatsApp or typed sign in and `true` after Google. Also consider a source check in `server/frontendNav.test.js` that pins the `/signin?google=1&next=%2Fbusiness` link and the `addGoogle` guard, as is done for the nav links.

### 🟡 No test proves the file name never reaches the activity log, `server/db/candidateSide.test.js:371`
**Problem**: the new test asserts that deleted `files` rows keep no name. The guarantee that matters for personal data is different: the `activity_log` rows for `entity_type = 'file'`, field `original_name`, must carry no `old_value` and no `new_value`. Those rows are written by `logChanges` on replace and remove (`resumes.js:59`, `resumes.js:79`). Today that holds only because `PERSONAL_FIELDS.file` lists `originalName`.
**Why it matters**: if the key is renamed or dropped, real résumé file names (which often contain a full name) land in the log in plain text. No test would fail.
**Suggested fix**: after the replace and the remove in the AC-12 test, read `activityLog` rows with `field: 'original_name'` and assert that `oldValue` and `newValue` are both null.

### 🟡 The new files the build and the schema need are untracked, while the PNG deletions are already staged
**Problem**: `git status` shows the deletions of `Applytop.png`, `Applybottom.png`, `aboutushero.png` and `once.png` staged. The 20 `.webp` files that `HeroSlider.jsx`, `MeetSera.jsx`, `AboutUs.jsx` and `ApplicationProcess.jsx` now import are untracked. So are `src/components/BackLink.jsx` and `prisma/migrations/20261217000000_resume_file_name/`.
**Why it matters**: a commit of only the staged and modified files would give a tree that fails `npm run build` (missing imports). Its `schema.prisma` would also have no migration for `original_name`. The next deploy from a clean checkout would then serve a Prisma client that queries a column the database does not have, so résumé reads would answer 500.
**Suggested fix**: when committing, `git add` the migration folder, `BackLink.jsx`, every new `.webp` and `scripts/compress-images.py` together with the code that uses them.

### 🟡 The form pictures are now 256-colour PNGs with dithering, `scripts/compress-images.py:37`
**Problem**: `youth.png`, `partner.png` and their light versions were 24-bit RGB (none had transparency, so nothing is lost there). They are now palette PNGs, quantised with median cut and Floyd-Steinberg dithering. On photographic or gradient content that can show grain or banding. They are also still 0.56 to 1.18 MB, so a lot of the gain is still on the table.
**Why it matters**: these pictures fill the side panel of the Early Builders and Early Partners forms, the main application path, in both themes. The forms are protected, which is why the .png names were kept.
**Suggested fix**: look at both forms in dark and light on a high-density screen before deploying. If the dithering shows, either quantise with more care (or keep RGB and only resize), or ask the owner to allow the one-line import change in the protected forms to a lossy WebP (about 150 KB each).

### 🟡 Confirm that support@youngzoneindia.com receives mail before deploying, `netlify/functions/verify-otp.js:566`, `netlify/functions/send-contact.js:118`
**Problem**: the reason for the switch is that works@ does not exist in Microsoft 365, so form mail bounced. Nothing in the repo shows that support@ exists either. The address is now also the DPDPA Data Protection Officer contact in both protected forms and the Terms.
**Why it matters**: if support@ is not a real mailbox or alias, every application and contact form email keeps bouncing. Erasure requests also go nowhere, which is a legal exposure under DPDPA.
**Suggested fix**: have the owner confirm that the mailbox or alias exists in M365 and receives external mail. Then send one real test through the contact form after the deploy (this review sent nothing).

## Nits
- ⚪ `server/db/resumes.js:89`, "View" still downloads as `Resume-<FirstName>.pdf`, while the block now shows the picked name. Consider using `originalName` in the download name for the owner's own copy (not for HR).
- ⚪ `src/pages/Business.jsx:157`, a demo account also has `emailVerified: false` and would read "You signed in with WhatsApp". It is harmless, but the copy could say "without Google".
- ⚪ `server/db/resumes.js:127`, `cleanFileName` removes `\p{Cc}` and `\p{Cf}` but not the line and paragraph separators (`\p{Zl}`, `\p{Zp}`). Truncation always adds `.pdf`, which is fine only because the server accepts PDFs alone.
- ⚪ `src/pages/SignIn.jsx:215`, the `addGoogle` view has no "not now" way back except the site header. A small link back to `next` would help people who change their mind.

## Strengths
- Personal data is handled with care. `originalName` is registered in `PERSONAL_FIELDS`, so the activity log names the change without values. It is set to null on replace, on remove and in `deleteResumeForUser`. It is never exposed to HR (`getApplicantResume` and the projections do not read it). It travels in a header, not the query string, so it stays out of Apache and Cloudflare logs.
- `cleanFileName` drops folders, control characters and text-direction characters (the RTL override trick) and caps the length by code points. The tests cover each case.
- The deploy order is safe. The migration adds a nullable column, covered by the existing default privileges for `yzi_app`. The browser checks `emailVerified === false` rather than "falsy", so a frontend that meets an older backend keeps the previous behaviour. The server already refuses a business sign up without Google (`businesses.js:22`), so the new screen is a better message, not the only check.
- `BackLink` relies on react-router's own `history.state.idx`. A page opened directly or in a new tab (the Sera pay screen opens Terms with `target="_blank"`) gets the plain link instead of leaving the site. Switching SignIn's Terms link to `<Link>` lets the back button work, and `ScrollToTop` keeps the page starting at the top.
- `NavLink` also sets `aria-current="page"`. The existing nav order test (`frontendNav.test.js`) still passes unchanged.

## Test coverage
Ran `node --test` on `server/frontendNav.test.js`, `server/db/candidateSide.test.js`, `netlify/lib/marketplace/small.test.js` and `server/frontendContract.test.js`: 26 of 26 pass. ESLint is clean on the changed JS and JSX files. The full `npm test` and `npm run build` were not run, because they would write generated and `dist/` files and this review was read only. Covered: storing, returning, stripping and clearing the file name, and the profile view showing it. Not covered: the HTTP header path, `me.emailVerified`, the activity-log values for `original_name`, the SignIn `?google=1` mode, the Business gate, BackLink and the Navbar active state. The last four need `/check verify` in a browser, since the repo has no DOM test runner.
