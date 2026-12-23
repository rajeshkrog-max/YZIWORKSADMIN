# 0020. One field validation standard for every form (Zod 4)

**Date**: 2026-12-23
**Status**: In Progress

## Summary

Every form field on the site gets a rule for what it may hold. For example, a name is letters only, a phone number is a real Indian mobile, and a skill is not a phone number. The rules live once, as Zod 4 schemas (Zod is a widely used checking library) in one shared folder. The browser and the server both use them, and the server has the final say. The browser refuses letters in digit only fields as you type, checks each field when you leave it, and checks everything again on submit. Records already saved that break a rule are listed on a read only owner page, and nothing old is changed automatically.

## Requirements

**User stories**:
- As a visitor filling any form, I want to be told right away, next to the field and in plain words, what is wrong, so that I can fix it before I submit.
- As the owner, I want junk like a phone number saved as a skill to be impossible, so that the lists and profiles stay clean.
- As the owner, I want a list of old records that break the new rules, so that I can decide what to fix.

**Acceptance criteria**:
- **AC-1**: Every field in the inventory below is checked by its field kind rule (Standard definition), in the browser and again on the server (OTP fields are browser only, see AC-15). A request that skips the browser and breaks a rule is refused, nothing is saved, and the answer keeps that route family's existing status code and envelope, adding `field` (see *Error shapes*).
- **AC-2**: Phone, OTP, pay, count and code fields refuse letters as you type or paste. A pasted `+91 98765-43210` becomes `9876543210` (phone inputs have no `maxLength`, so the paste is cleaned before any cut). A decimal in a whole number field (`12.5`) shows "Please use whole rupees" and is never silently changed.
- **AC-3**: Each field is checked when it loses focus and again on submit. The message shows under the field (linked with `aria-describedby`, field marked `aria-invalid`) and clears as soon as the value is valid. Submit moves focus to the first invalid field. Typed values are never cleared by an error.
- **AC-4**: Person names accept letters in any script plus space, `.`, `'`, `’` and `-`, from 2 to 120 characters, must start with a letter and hold at least 2 letters. `Shivam Rao`, `शिवम`, `O'Brien` and `J. R. Rao` pass. `Shivam123`, `9011256256` and `@@` fail.
- **AC-5**: Skill names (typed on Profile, the HR job editor, CSV or Excel import, AI job draft, HR Lists rename) are 2 to 60 characters (60 is the existing import limit) of letters, digits, space and `+ # . & / - ( )`, hold at least one letter, and are not a phone, an email or a link. `C++`, `C#`, `Node.js`, `HTML/CSS` and `Class 12` pass. `9011256256` fails. HR Lists refuses to approve or rename to a name that fails.
- **AC-6**: Company names, business names and job or role titles are 2 to 120 characters (or the field's existing larger limit) of letters, digits, spaces, dashes of any kind, straight and curly quotes, and `& . , ( ) / + # @ : | % ! _ ₹`. They hold at least one letter and pass the AC-9 contact check. `Sales Executive – Pune` and `B2B Sales | Mumbai` pass.
- **AC-7**: Every email field is checked for shape (trimmed and lower cased first, then checked, at most 254 characters, so ` A@B.com` passes as `a@b.com`). On the server, every changed email value also refuses throwaway domains and domains with no mail server, using the existing `checkEmailDomain`. A DNS fault or a timeout over 3 s lets the email through. Lookups are cached per domain for 10 minutes in the process, and an import checks at most 5 domains at a time.
- **AC-8**: Every link field accepts `acme.in` or `https://acme.in` and stores `https://acme.in`. It must be http or https with a dotted host and no spaces, within the field's existing limit (websites 200 characters today).
- **AC-9**: Every free text field and every `orgText` field refuses text that holds a phone number, an email address or a link (detector rules in the Standard definition). The message names what was found ("Please remove the phone number"). Qualifications like `B.Com`, batch years like `2024 2025 2026` and lakh amounts like `3 00 000` are not mistaken for contacts.
- **AC-10**: Number fields take whole numbers in these ranges: pay from ₹1 to ₹1,00,00,000 with from not above to (sent and stored as paise, as today); openings and people needed 1 to 1,000; hours per week 1 to 84; experience 0 to 50 years; Early Builders age 14 to 100; Early Partners years in business 0 to 100; duration 1 to 60.
- **AC-11**: Date fields must be real dates. Date of birth gives an age of 14 to 100. The existing 18+ or guardian consent rule (`meetsAgeRule`) is unchanged and still decides who may apply. Job start date and apply by fall from today to 2 years ahead, and apply by is on or before the start date when both are set. Available from falls from today to 1 year ahead. Engagement start and end fall from 2 years back to 5 years ahead, with end not before start. An interview time is from now to 1 year ahead. HR filter dates must be real, from 2020-01-01 to today plus 1 year, with from not after to. "Today" is the date in India, from the existing `indiaToday()` in `netlify/lib/marketplace/age.js`.
- **AC-12**: On an edit form, a stored value that predates these rules and was not changed is accepted by the server, so nobody is locked out of saving. "Unchanged" means the cleaned sent value equals the cleaned stored value (`cleanLine` and the kind's own normalising: lower case for email, `https://` for links). A rule spanning two fields (pay pair, apply by before start, end after start) runs only when one of its fields changed. Each route names the row it compares against (*Legacy sources*). In the browser, a field whose initial value fails its rule shows a soft note ("Please update this to save it cleanly") instead of an error, until it is edited.
- **AC-13**: AI job draft: skill names that fail AC-5 are shown as flagged chips, and HR must fix or remove each before saving. A drafted text field that fails AC-9 is shown with its error and must be edited before the job can be saved. CSV or Excel import: a row with a failing value is listed as an error with the field and reason, and the valid rows still import.
- **AC-14**: A read only page at `/hr/data-check` (owners and admins only; everyone else gets 403) lists the stored records that break a rule: record kind, field, rule broken, and a link to the screen that edits it, or "only the person can fix this" where no HR screen edits it. It changes nothing, has no fix buttons, and runs shape rules only (no DNS lookups).
- **AC-15**: The Early Builders form, Early Partners form, contact form and Sera login steps follow the same rules. Their paths, payload shapes and OTP flows stay the same.
  - The browser runs the whole form schema, plus the server check (`POST /.netlify/functions/check-application`, validate only), before the MSG91 widget opens. Nobody has to redo an OTP because of a field error.
  - `verify-otp` checks `formData` in both request shapes it accepts today (the widget shape with `msg91Token`, and the older top level shape).
  - OTP digits are checked in the browser only (MSG91 verifies them; the server sees only a token).
  - Sera rejoin and member login skip the new rules for identities already stored.
  - The duplicate applicant check (`server/formPhones.js`) hashes the number after `indianMobile` cleaning.
- **AC-16**: A server setting `FIELD_RULES_LOG_ONLY` (a comma list of `sera`, `early`, `contact`) makes those route families log the refusal they would have made (route, field and rule, never the value) and accept the request, instead of refusing it. It ships set to `sera,early,contact` for the first week, then the owner empties it. Browser checks run either way. Changing it needs only a restart.

## Decision

**Chosen option**: Option 1: Zod 4 schemas in one shared folder, used by browser and server, new code and every listed form at once.

Every field kind is one Zod 4 (classic, `import * as z from 'zod'`) schema in `netlify/lib/fields/`. Form schemas compose them. The server parses with them before calling any module, and the browser uses the same schemas through one small form hook.

**Implementation skills**: none. No official Zod agent skill exists (the only skill in Zod's own repo, `colinhacks/zod@triage`, is for triaging Zod issues). Community Zod skills were offered and declined by the owner (official only).

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Standard definition

**Canonical pattern**:
```js
// netlify/lib/fields/kinds.js: one schema per field kind (pure, no I/O, browser and server)
import * as z from 'zod'
import { cleanLine } from '../marketplace/names.js'
import { findContact } from './contact.js'

const line = (v) => cleanLine(v).normalize('NFC')
// Clean first, then check (a pipe), so ' A@B.com' is checked as 'a@b.com'. Every normalising kind follows this order.
export const email = z.string().trim().toLowerCase().max(254, 'Please use a shorter email').pipe(z.email('Please enter a valid email'))
// '' or null → null for a field the form does not require
export const optional = (kind) => z.union([z.literal('').transform(() => null), z.null(), z.undefined().transform(() => null), kind])
export const personName = z.string().transform(line)
  .pipe(z.string()
    .min(2, 'Please enter your name')
    .max(120, 'Please keep your name under 120 characters')
    .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u, 'Please use letters only in your name')
    .refine((s) => (s.match(/[\p{L}]/gu) ?? []).length >= 2, 'Please enter your name'))

export const freeText = (max) => z.string().transform(cleanBlock)
  .pipe(z.string().max(max, `Please keep this under ${max} characters`)
    .superRefine((s, ctx) => { const hit = findContact(s); if (hit) ctx.addIssue({ code: 'custom', message: `Please remove the ${hit}` }) }))

// netlify/lib/fields/forms.js: a form schema composes kinds
export const profileForm = z.object({ name: optional(personName), headline: optional(freeText(120)), /* … */ })

// server: one call; each route keeps its family's error envelope (see Error shapes)
const parsed = parseForm(profileForm, body, { before: storedProfile, codes: PROFILE_FIELD_CODES }) // AC-12; codes map body keys to today's field codes
if (!parsed.ok) throw new MarketplaceError(400, { error: 'invalid', field: parsed.field, message: parsed.message }) // this route's existing status

// browser: one hook for every form
const form = useFieldForm(profileForm, initialValues) // blur + submit checks, digit filtering, aria wiring
```

**Field kinds** (all in `netlify/lib/fields/kinds.js`; every text kind first runs `cleanLine` or `cleanBlock` and NFC normalisation):

| Kind | Rule | Output |
|---|---|---|
| `personName` | AC-4 | cleaned string |
| `email` | trim, lower case, max 254, then `z.email()` (AC-7); server adds the cached `checkEmailDomain` for changed values | lower case string |
| `indianMobile` | strip space `.` `-` `(` `)`; drop a leading `+91`, `91` (12 digits) or `0` (11 digits); then `^[6-9]\d{9}$` | 10 digits |
| `otp(n)` | browser only: exactly `n` digits, 6 for the MSG91 widget (Early forms, sign in), 4 for the Sera WhatsApp step | digits |
| `accessCode` | trimmed, upper cased (the server already compares codes upper cased, `server/store.js`), `^[A-Z0-9_-]{3,40}$` | upper case string |
| `skillName` | AC-5 | cleaned string |
| `cityName` | letters any script, space, `. ' - ( )`, 2 to 80 (80 is the import limit), at least one letter | cleaned string |
| `orgText(max)` | AC-6 (company, business, job title, role, "Other" choices, subject) | cleaned string |
| `link(max)` | AC-8 | `https://` URL string |
| `freeText(max)` | `cleanBlock`, max per field (existing limits kept), AC-9 contact check | cleaned string |
| `searchText(max)` | `cleanLine`, the box's existing max (intake 60, HR Lists 40, others 100), nothing else | cleaned string |
| `paise` | wire and stored value: whole number 100 to 1,000,000,000 (₹1 to ₹1 crore); a pair adds from ≤ to. The screen shows and takes whole rupees and multiplies by 100 | integer |
| `count(lo, hi)` | whole number in range (AC-10) | integer |
| `isoDate(range)` | `YYYY-MM-DD`, real calendar date, range per AC-11, today from `indiaToday()` (`age.js`) | string |
| `isoDateTime(range)` | real local date and time from a `datetime-local` input, India time, range per AC-11 | ISO string |
| `oneOf(list)` | `z.enum` over the existing constant lists (`WORK_MODES`, `PAY_UNITS`, …) | string |
| `tagId` / `tagIds(max)` | UUID, unique, max count | string[] |
| `optional(kind)` | `''`, null or missing becomes null, otherwise the kind's rule | value or null |

**Required fields**: a field is required exactly where the form and its server route require it today (the field is marked required in the page, or the route refuses it missing). The rules do not change what is required; every other field is wrapped in `optional()`. Profile name stays optional on save (it is a missing item, not a refusal).

**Error shapes** (AC-1; keep each family's envelope, add `field`):
| Family | Today | With this standard |
|---|---|---|
| Netlify form handlers (`verify-otp`, `send-otp`, `send-contact`, new `check-application`) | 400 `{ error: '<plain text>' }`, shown as is by the forms | 400 `{ error: '<plain text from the schema>', field }` |
| Sera login routes (`server/index.js`) | 200 `{ ok: false, error }` | unchanged envelope, `error` is the schema text, plus `field` |
| Marketplace routes | 400 or 422 `{ error: 'invalid', field }` per route (`server/db/errors.js`) | each route keeps its current status; body adds `message` |

**Field codes**: `parseForm` turns the first Zod path segment into the field code the page already expects, through a per form map in `forms.js` (for example `birthDate → birth_date`, `expectedPayPaise → expected_pay`, `hoursPerWeek → hours_per_week`). A form without a map uses the body key.

**Legacy sources** (AC-12, the stored row each edit route compares against): profile and availability → the candidate profile and user rows the route loads (availability: add a read of the current row first); HR job edit → the opportunity row; business, business team, HR team → the business or member row; employer → the employer row; HR Lists rename → the tag row (`loadSkill`). Create forms (sign in, Early forms, contact, new job, import) have no stored row: every value must pass.

**Contact detector** (`netlify/lib/fields/contact.js`, AC-9): returns `'phone number' | 'email address' | 'link' | null`.
- Phone: find runs of digits joined only by spaces, dots or dashes (an optional leading `+`). Strip the separators. It is a phone if the result matches `^(?:\+?91|0)?[6-9]\d{9}$` (a mobile) or `^0\d{10}$` (a landline with its area code). So `2024 2025 2026`, `2024-25` and `3 00 000 - 4 00 000` do not trip it.
- Email: `\S+@\S+\.[a-z]{2,}` (case ignored).
- Link: `http://`, `https://`, `www.`, or a bare domain whose name before the dot has at least 2 characters and ends in `.com`, `.in`, `.co.in`, `.org`, `.net`, `.info` or `.biz` (case ignored). So `B.Com` and `M.Com` pass. Tech names are excepted: `asp.net`, `vb.net`, `ado.net`.
- Unit tests run it against the sample EMT and campus job texts in `netlify/lib/marketplace/feedJobs/fixtures/` and `campusJobs.js`: no false hits allowed on their descriptions except real contacts.

**Field inventory** (every form and the kind each field uses):

| Form (file) | Fields → kind | Server check point |
|---|---|---|
| Profile (`src/pages/Profile.jsx`) | Full name → personName; Headline → freeText(120); About → freeText(2000); Date of birth → isoDate(age 14 to 100); Hours → count(1,84); Expected pay → paise + oneOf(PAY_UNITS); Available from → isoDate(today, +1y); skills, city, kinds of work → tagIds; new skill typed → skillName | `readProfileInput` (wrap with the schema) |
| Availability card | Available from → isoDate(today, +1y) | `/me/availability` |
| Sign in (`SignIn.jsx`), PhoneVerify | Full name → personName; Email → email; phone → indianMobile; OTP → otp(6), browser only | `/api/sera/member-login` (stored identities exempt), marketplace sign in, phone verify |
| Sera login (`WhatsAppStep`, `ManualIdentityStep`, `StudentCodeStep`, `DemoAccess`) | name → personName; email → email; WhatsApp → indianMobile; OTP → otp(4), browser only; codes → accessCode; demo name optional personName | `netlify/lib/seraLogin`, `server/index.js` login routes |
| Early Builders (`EarlyBuildersForm.jsx`) | first, last name → personName; email; phone → indianMobile; age → count(14,100); role, other field, other qualification, other source → orgText(120); about → freeText(2000); OTP → otp(6); selects → oneOf | `netlify/functions/verify-otp.js`, `send-otp.js` |
| Early Partners (`EarlyPartnersForm.jsx`) | full name → personName; business name, role, industry other, other source → orgText(120); city → cityName; email; phone → indianMobile; years → count(0,100); talent need, anything else → freeText(2000); OTP → otp(6) | same |
| Contact (`Footer.jsx`) | name → personName; email; phone → indianMobile; subject → orgText(150); message → freeText(2000) | `netlify/functions/send-contact.js` |
| Feed apply, résumé uploads | file checks unchanged | unchanged |
| HR job editor (`HrJobEdit.jsx`) | Title, Company name → orgText; Description, What they will do, What they need, Perks → freeText; Pay from/to → paise pair; Openings → count(1,1000); Experience → count(0,50); Duration → count(1,60); Hours → freeText(100); Start date, Apply by → isoDate(today, +2y), apply by ≤ start; new skill → skillName; selects → oneOf | HR job routes (`server/db/jobs.js` inputs) |
| HR import (`HrJobImport.jsx`) | each row through the HR job schema (AC-13) | `jobImports.js`, `jobImportRules.js` |
| HR intake, Business requirement (`HrIntake.jsx`, `BusinessRequirement.jsx`) | Role title → orgText; What will the person do → freeText; People needed → count(1,1000); pay pair → paise; Start date → isoDate(today, +2y); JD paste text → length only (it is source text, not stored); drafted fields per AC-13 | `jdDraft.js`, requirement routes |
| Business, Business team, HR team (`Business.jsx`, `BusinessTeam.jsx`, `HrTeam.jsx`) | Your name, Contact name → personName; Business name → orgText; Website → link(200); WhatsApp → indianMobile; colleague email → email | business and team routes |
| Employer picker (`EmployerPicker.jsx`), HR employers | Company name → orgText; Contact person → personName; Contact phone → indianMobile; Website → link(200); Reason → freeText(500) | employer routes |
| HR engagements, applications, matching, jobs, lists | Agreed pay → paise; Start/End → isoDate, end ≥ start; note, reason → freeText(2000); Job number → count(1, 10^9); search boxes → searchText; filter dates → isoDate pair; skill to keep, rename → skillName | respective HR routes, `tagLists.js` |
| Job detail (`JobDetail.jsx`) | A note for YZI → freeText(1000) | apply route |
| Applicant card (`ApplicantCard.jsx`) | Interview time → isoDateTime(now, +1y); notes → freeText(2000) | HR application routes |
| Job status bar (`JobStatusBar.jsx`) | Reason → freeText(500) | HR job status route |
| Assessment (`Assessment.jsx`) | each written answer → freeText(existing answer limit) | assessment submit route |
| Work list, Tag search, City picker | search → searchText(100); typed city → cityName; typed skill → skillName | feed and tag routes |

Every number in brackets above is the final limit. Where a server module today allows more for stored text, the larger existing limit wins (and the builder writes that number into `forms.js`); search boxes keep their existing limits. The build must not shorten a limit live data already relies on. The report (AC-14) shows any record over a limit.

**Owner report** (AC-14): `GET /api/marketplace/hr/data-check`, owners and admins only (`isAdminViewer`), rate limited to 10 requests a minute per person, read only, shape rules only (no DNS). It runs the stored values of these tables through the same kinds: `users` (name, email, phone), `candidate_profiles` (headline, about, links), `tags` (active skill and city labels), `opportunities` (title, company, texts, pay, counts), `employers`, `businesses`, `requirements`. It returns `{ items: [{ kind, id, field, rule, fixPath }], counts, scannedAt }`, at most 500 items per kind. For fields listed in `PERSONAL_FIELDS` it returns no value, only the field and the rule. For other fields it returns the value cut to 60 characters. Sera interview files and the emailed Early form submissions are not scanned, since they are not stored in this database.

**Value sourcing**:
| Action | Value | Source |
|---|---|---|
| Date range checks | today | the existing `indiaToday()` in `netlify/lib/marketplace/age.js` (Asia/Kolkata) |
| AC-12 legacy pass | the stored value | the row the route already loads before saving (profile, job, business, employer) |
| AC-7 domain check | DNS resolver | the server's existing `dns/promises` resolver passed to `checkEmailDomain` |
| Error text | message per issue | the Zod issue message set in `kinds.js` (one place, plain words) |
| Report fix link | `fixPath` | a per kind map in the report module (for example skill → `/hr/lists?q=<label>`, job → `/hr/jobs/<ref>`); `null` for users and candidate profiles, shown as "only the person can fix this" |
| Safety switch | log only families | env `FIELD_RULES_LOG_ONLY`, read at start (AC-16) |
| Email domain cache | earlier lookup result | in process map, 10 minute life, keyed by domain |
| OTP length | 6 or 4 | the flow: MSG91 widget 6, Sera WhatsApp 4 (today's values in the forms) |

**Security model**: Validation never replaces auth. Each route keeps its own guard. The report is owners and admins only, read only, and holds no personal values. Error messages never echo the submitted value. The server is the authority, and browser checks are only for convenience.

**Replaces**:
- The copied email regex `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` in `seraLogin/index.js`, `server/db/users.js`, `server/db/legacySera.js`, `typedIdentity.js`.
- The copied phone regex `/^[6-9]\d{9}$/` in `SignIn.jsx`, `PhoneVerify.jsx`, `WhatsAppStep.jsx`, `send-otp.js`, `send-contact.js`.
- Length only checks on names, titles, skill names and free text in `profileRules.js`, `tags.js` (`tagsFromNames`), `tagLists.js` and the HR and business routes.
- Ad hoc per form error state in the Early forms, Footer and marketplace pages (the shared hook takes over).

**Enforcement**:
- An ESLint `no-restricted-syntax` rule (in `eslint.config.js`, ignoring `netlify/lib/fields/`) fails `npm run lint` on the two known regex literals: `Literal[regex.pattern='^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$']` and `Literal[regex.pattern='^[6-9]\\d{9}$']`.
- `netlify/lib/fields/routes.js` exports a map from each POST, PUT and PATCH route in the inventory to its form schema, and each route parses through that map. `server/frontendContract.test.js` asserts that every write route the browser calls is in the map.
- Each kind has unit tests (`netlify/lib/fields/*.test.js`) with the pass and fail examples from the ACs.

**Rollout**: one release (owner's choice). It is built and checked locally form by form, then deployed once (backend, then frontend). Existing data is not changed. AC-12 keeps old values saveable, and AC-14 lists them.

**Exceptions**:
- Values a provider gives us (Google profile name, job feed text, EMT jobs) are not typed by a person and are not checked on the way in. They are checked only if someone edits them in a form.
- The JD paste box and the JD file are source text for the AI draft and only have their existing size limits. The fields drafted from them are checked (AC-13).
- File uploads keep their existing PDF and type checks.

## Build plan

1. Add `zod` (^4.6.7, current on 2026-12-23) as a direct dependency (`dependencies`, since the server installs without dev packages). Create `netlify/lib/fields/` with `kinds.js`, `contact.js`, `dates.js`, `forms.js` and `parseForm` (with the AC-12 `before` option), plus unit tests for every kind. Satisfies **AC-1**, **AC-4** to **AC-12**.
2. Add the browser hook `src/components/forms/useFieldForm.js` (blur and submit checks, digit filtering, focus to the first error, aria wiring) and an error line component. Satisfies **AC-2**, **AC-3**.
3. Wire Profile, availability, sign in and phone verify on browser and server. Satisfies **AC-1** to **AC-4**, **AC-7**, **AC-10** to **AC-12**.
4. Wire skill name rules in `tagsFromNames`, `tagLists.js` (rename, approve, merge target), the AI draft and import. Satisfies **AC-5**, **AC-13**.
5. Wire the HR job editor, intake, business requirement, business, teams, employers, engagements, applications, matching, lists and job detail note. Satisfies **AC-1**, **AC-6**, **AC-8** to **AC-11**.
6. Wire the Early Builders and Early Partners forms, the contact form and the Sera login steps, with server checks in `verify-otp` (both request shapes), `send-otp`, `send-contact`, the new validate only `check-application` (run before the OTP widget opens) and the Sera login routes (stored identities exempt). Remove `maxLength` from phone inputs, hash phones after cleaning in `formPhones.js`, and add the `FIELD_RULES_LOG_ONLY` switch. Keep paths and payloads. Satisfies **AC-15**, **AC-16**, **AC-2**, **AC-4**, **AC-7**.
7. Build the read only report endpoint and the `/hr/data-check` page. Satisfies **AC-14**.
8. Add the lint rule and the contract test, run the full ship checks, and check every form in the browser before the one deploy. Satisfies **AC-1**.

## Consequences

**Positive**:
- One place defines what each kind of field may hold, so the browser and the server can no longer disagree.
- Junk like a phone number saved as a skill, or digits in a name, stops at the door.
- People see what is wrong next to the field, while they can still fix it.

**Negative / tradeoffs**:
- A new dependency in the browser bundle (Zod 4 classic, about 5 KB gzipped for a small schema, more as schemas grow).
- Refusing contact details in every free text field will refuse some genuine text: an HR description that says "apply at careers@company.com", or a contact message that adds a second phone number. HR and visitors must rephrase.
- One release touches about 33 form files and their server routes, including the two live application forms and the paid Sera login. That is a large surface to check before one deploy.
- The AC-12 legacy pass means old bad values stay until someone edits them, or the owner fixes them from the report.

**Neutral**:
- New pattern for every future form: compose kinds in `forms.js`, use `useFieldForm` in the page.
- Server error responses gain a `message` field next to the existing `error` and `field`.

## Follow-up

- [ ] Before deploy, check that every existing student and demo code matches `accessCode` (`^[A-Z0-9_-]{3,40}$`). If one does not, widen the pattern rather than lock out a code holder.
- [ ] One week after launch, review the log only entries (AC-16), then empty `FIELD_RULES_LOG_ONLY` so the server enforces on Sera, Early and contact routes too.
- [ ] `/scope` can enroll this as a feature row so its progress is tracked (no row exists today).
- [ ] `/sync` should record in AGENTS.md: "Field rules live in `netlify/lib/fields/` (spec 0020)", and that community Zod skills were declined (official only).
- [ ] After a month, review how often AC-9 refuses HR descriptions and contact messages, and loosen it there if it hurts more than it helps.
