# Review, feat/sera-vapi-squad, 2026-12-23

**Reviewed by**: Sonnet 5.5 (review subagent; author model not stated)
**Scope**: about 80 tracked files plus 30 new files, uncommitted vs HEAD (spec 0020, one Zod 4 field standard)
**Verdict**: Changes requested

## Summary
One shared Zod 4 field layer (`netlify/lib/fields/`) now drives every form in the browser and the server. The design is sound: `parseForm` is pure and never throws, the AC-12 "unchanged value passes" pass is implemented once, error messages never echo values, the owner report hides personal fields, and the new files are covered by the deploy `RUNTIME` list. The headline problems are about live users: the log only safety switch does not ship switched on, the browser enforces some Sera login rules regardless of that switch, the contact detector flags ordinary pay ranges as phone numbers, and the Profile screen makes the name required against the spec.

## Major

### 🟠 `FIELD_RULES_LOG_ONLY` does not ship set; the default is full enforcement, `server/fieldRules.js:75`, `.env.example:78`, `scripts/deploy-yzivps.sh`
**Problem**: AC-16 says the setting "ships set to `sera,early,contact`" for the first week. `readLogOnly(undefined)` returns an empty set, so an unset variable means enforce. `.env.example` leaves it empty, and the deploy script does not add it to the server `.env` (no match for `LOG_ONLY` in `scripts/`). Deploying as written turns enforcement on for the paid Sera login, the Early forms and the contact form at once.
**Why it matters**: the switch is the only protection for the live applicant and paid interview flows, and it only works if someone remembers a manual server edit before deploy.
**Suggested fix**: have the deploy script add `FIELD_RULES_LOG_ONLY=sera,early,contact` when the key is absent (as it does for the other names), or make the code default to log only for these three families until the variable is set explicitly. Add a line to the deploy checklist either way.

### 🟠 Browser filters ignore the log only switch and may refuse real student codes, `src/components/forms/typingFilters.js:25`, `src/components/sera/login/StudentCodeStep.jsx:64`, `src/components/sera/login/DemoAccess.jsx:76`
**Problem**: `codeInput` removes every character outside `A-Z0-9_-`, cuts to 40, and upper cases, so a code containing a dot, space, slash or other character can no longer be typed. The server side can be set to log only, but this filter runs in every browser regardless. The spec's own pre-deploy follow-up ("check that every existing student and demo code matches `accessCode`") is still unchecked, and `verify.md` does not record it.
**Why it matters**: a campus student with a real code that falls outside the pattern is locked out of a paid or sponsored interview, silently, because the box eats the character.
**Suggested fix**: check the live `student_codes.json` and demo codes on YZINEW against `^[A-Z0-9_-]{3,40}$` before deploy, and widen the pattern if any miss. Record the result in `verify.md`.

### 🟠 Contact detector flags ordinary pay ranges as a phone number, `netlify/lib/fields/contact.js:5-28`
**Problem**: a run of digits joined by space or dash is collapsed and tested as a mobile. `Salary 70000-80000 per month`, `Pay 60000 - 70000` and `70000 80000` all return `'phone number'` (run through `findContact`; I tried them). Five digit ranges starting 6 to 9 become `7000080000`, a valid mobile shape. `Salary ₹70,000-₹80,000` and `3 00 000 - 4 00 000` pass, which is why the existing tests do not catch it.
**Why it matters**: AC-9 applies to every job description, perks, requirement, headline, About, application note, HR reason and assessment answer. Salary ranges are the most common thing HR writes, so legitimate saves will be refused with "Please remove the phone number" and no clue why.
**Suggested fix**: do not treat a run as one number when a separator splits it into two groups that are each 5 or 6 digits (or require the first group after a dash or space to be 10 digits on its own, or 5+5 only when the pieces look like a phone grouping `98765 43210`). Add `70000-80000`, `60000 - 70000` and `70000 80000` to `contact.test.js`.

### 🟠 Profile makes the name required in the browser, against the spec, `netlify/lib/fields/forms.js:72`, `src/pages/Profile.jsx` (`checkAll(form)` on save)
**Problem**: `profileScreen.name` is plain `personName`, while the spec ("Profile name stays optional on save, it is a missing item, not a refusal") and the server's `profileForm` use `optional(personName)`. `checkAll(form)` checks every key, so an account whose name is `''` (typed email sign in creates names as `''`) cannot save any other change until a name is typed. The old code let them save and showed "Incomplete".
**Why it matters**: a behaviour change on a live screen that the spec says must not change; it blocks partial saves for exactly the accounts that most need to finish a profile.
**Suggested fix**: use `optional(personName)` in `profileScreen`; the "missing item" logic already tells the person a name is needed.

## Minor

### 🟡 Stricter email check is enforced even in log only mode, `server/db/users.js:30`, `netlify/lib/seraLogin/index.js:14`, `server/db/legacySera.js:42`
`isValidEmail`, `normaliseEmail` and the legacy import now use `z.email()`, which refuses addresses the old regex accepted (underscore in the domain, local part ending in a dot, punycode TLDs with digits, `!#$%&*` in the local part). These checks are not behind the log only switch. A stored account or session with such an address cannot sign in typed, and `legacyPeople` silently drops those people from the legacy Sera proof. Probably rare; worth a one off check of stored emails against the kind before deploy (the owner report does this for `users`).

### 🟡 Duplicate applicant check weakens in log only mode, `server/formPhones.js:21`
`tenDigits` now returns `null` for anything `indianMobile` refuses (before it kept the last 10 digits). With `early` in log only, a number with a stray letter passes the field check and then skips `phones().has(...)`, so a repeat applicant can get past the one application per number rule. Low risk (the MSG91 token still has to prove the number) but it is a behaviour change.

### 🟡 `check-application` can answer 500 on a JSON `null` body, `server/formEndpoints.js:90`
`JSON.parse('null')` gives `null`, then `request.formType` throws. `guardFields` and `guardContact` are safe (`request?.`), this route is not. Only direct callers hit it. Use `request?.formType`.

### 🟡 Lazy chunks have no error boundary, `src/components/Footer.jsx:72`, `src/pages/MeetSera.jsx:300`
`ContactModal` (footer on every page) and `SeraLogin` (rejoin links and the database-down fallback) now load on demand with `Suspense fallback={null}`. If the chunk fails (offline, or a hashed file missing after a deploy for a tab opened before it), React throws and the page goes blank; nothing in `src/` has an `ErrorBoundary`. The pre-existing lazy routes have the same weakness, but `SeraLogin` is the fallback people use when other things are down. Add a small boundary (or a retry on import failure) around these two.

### 🟡 Browser typed-identity check has no stored-identity exemption, `src/components/sera/login/typedIdentity.js:5`, `src/components/sera/login/SeraLogin.jsx:60`
The server skips name and email rules for an email that already has an interview (AC-15), but `typedIdentityOrNull` runs `personName` and `email` for everyone, so a returning visitor whose stored name has a digit or bracket (the old code only needed one letter) cannot continue from the older card, and the server exemption never gets to apply. Soften the browser check to "name has a letter, email has the old shape" for the rejoin path, or only show the rule messages as advice there.

### 🟡 Hidden Available from date can block a Profile save invisibly, `src/pages/Profile.jsx` (`checkAll(form)`), `netlify/lib/fields/forms.js:76`
The browser checks `availableFrom` even when the Available from box is not shown (availability is not "available from"); the server ignores it in that case (`availability === 'available_from' ? ... : null`). A past date left in state gives a red field the person cannot see, and focus has nowhere to go. Pass `keys` without `availableFrom` unless that box is visible.

### 🟡 Domain check runs before authorization on two team routes, `server/marketplace/routes.js:445` (HR team), `server/marketplace/businessTeamRoutes.js` (invite)
`marketplaceEmailDomain` does the DNS lookup before `grantRole` / `inviteBusinessMember` check owner rights, so a non owner gets a domain message (an existence oracle) and causes lookups before the 403. Move the call after the permission check, or run it inside the repository function.

## Nits
- ⚪ `netlify/lib/marketplace/assessment.js:2`, the new `import` sits in the middle of the file's header comment block.
- ⚪ `src/components/sera/login/ManualIdentityStep.jsx`, `maxLength` rose to 120 but `typedIdentity` on the server still cuts the name to 60; keep the two the same.
- ⚪ `src/components/forms/typingFilters.js:13`, a real mobile number that starts with 91 and gets a 12th digit typed is silently rewritten (the first 91 is dropped as a country code).
- ⚪ Spec AC-14 and the Field inventory say `/hr/data-check`; the page and the report links use `/recruitment/data-check` (that is where the other HR pages are). Update the spec text.
- ⚪ `server/db/employers.js:18`, `checkEmployerFields` merges only the cleaned `website` back; a changed `contactPhone` or `contactName` is validated but stored as typed (check `cleanFields`). An unchanged legacy `acme.in` website is also rewritten to `https://acme.in` on any save.

## Strengths
- `parseForm`/`formErrors` are pure, never throw (transforms report issues instead of throwing, `same()` is wrapped), and the cross field rules run only when a field changed. Refusals reach every family as `MarketplaceError` (422 with `error: 'invalid'`, `field`, `message`), so no new 500 path appears on marketplace routes.
- The log line in `enforceOrLog` carries family, route, field and rule text only, and none of the Zod messages in `kinds.js` repeat the value; `fieldGuards.test.js` asserts the number does not appear.
- The owner report returns no value for `PERSONAL_FIELDS` (and adds contact name and phone), is admin only twice (route and repository), rate limited, read only, shape rules only.
- AC-12 is handled once, by comparing cleaned sent and stored values, and wired to the row each route already loads. The new files are in the deploy `RUNTIME` list (`server/fieldRules.js` explicitly, `netlify/lib` and the db and marketplace folders whole), and the load check imports `fieldRules.js`.
- Sera login keeps its 200 `{ ok: false }` envelope, member login and phone login are untouched, and the stored-identity exemption is done on the server.
- The ESLint rule and `ROUTE_FORMS` contract test make new forms declare their schema.

## Test coverage
`netlify/lib/fields/*.test.js` (25 tests, all pass when run directly; `node --test netlify/lib/fields/` as a directory argument fails on this Windows setup, the glob works), `server/fieldGuards.test.js`, `server/typingFilters.test.js`, `server/db/fieldRules.test.js`, `fieldLintRule.test.js` and `marketplace/dataCheck.test.js` cover the kinds, AC-12, the guards, log only, typing filters and the report. I did not run the full `npm test` (it spawns servers). Gaps: no test for pay ranges in the contact detector (the Major above), none for the default value of `FIELD_RULES_LOG_ONLY` or the deploy adding it, none for `check-application` with a `null` body, none for the browser typed identity versus a stored identity, and the Early forms were not driven in a browser (unlinked, as `verify.md` says; only their server routes were checked).
