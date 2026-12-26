# 0007. HR job import, flags, visibility and gated apply (Jira YW-4)

**Date**: 2026-11-29
**Status**: In Progress

## Summary

This is the build spec for Jira epic YW-4 (stories YW-1, YW-2 and YW-3, written by Anurag on 28 Nov). A new HR role can bulk import jobs from a CSV or Excel file, edit any job, and switch three flags on each job: Active, Visible and Masked. The public job board at `/jobs` follows those flags: hidden jobs never leave the server, expired jobs show greyed with "Oops, you just missed this opportunity.", and a masked company shows as `********` to anyone not signed in, enforced in the database itself. Applying needs a sign in, which this spec also builds (a signed cookie session over the three ways in from spec 0006).

Where the Jira cards and spec 0006 disagree, the cards win (owner, 29 Nov); the changes are listed under *Changes to spec 0006*. Excel files are turned into CSV inside the HR person's browser, so the server only ever reads CSV. It covers scope features 15 (sign in and the HR role), 17 (core loop), 19 (masking), part of 26 (job management) and the new feature 39 (bulk job import).

## Requirements

**User stories**:
- As an HR user, I want to bulk import jobs from CSV or Excel with safe default flags and a partial success error report, so valid jobs load at once and bad or duplicate rows never block the upload. (YW-1)
- As an HR user, I want sole access to edit job fields and switch Active, Visible and Masked, while everyone else sees jobs read only and never sees those flags. (YW-2)
- As a platform user, I want the job list, job details, company masking and Apply to follow my sign in state and each job's flags, with masking enforced at the database layer. (YW-3)
- As an owner, I want to give and take away the HR and admin roles by email, so the business team can run jobs without seeing everything.

**Acceptance criteria** (the contract):

*Roles and sign in*
- **AC-1**: Owners (spec 0006 AC-17, on a Google session) grant or revoke the `hr` or `admin` role by email on `/hr/team`. The target must exist with a verified email (signed in once with Google), else `404 {"error":"no_account"}` or `422 {"error":"email_not_verified"}`. Each user holds at most one active grant; changing role revokes the old grant and adds a new one; every grant and revoke is logged. `isAdmin` counts only owners and active grants with `role = 'admin'`; `isHr` counts active grants with `role = 'hr'`; HR rights (`canManageJobs`) are `isAdmin || isHr`, always with a verified email. An HR user gets the same answer as a signed in candidate (404 or 403) on every spec 0006 admin only read.
- **AC-2**: A person signs in on `/signin` with Google, with WhatsApp OTP alone (existing account), or with a typed email plus WhatsApp OTP, following spec 0006 AC-20 exactly (same error names). Success issues a fresh session cookie; `GET /api/marketplace/me` returns the user; sign out clears the cookie. A session issued before `sessions_revoked_at` is a guest. A session is refused after its idle limit (12 hours for anyone with HR, admin or owner rights at the time of the request, 30 days for everyone else) or 90 days after sign in. After sign in the person returns to `next` (a same site path starting with `/` and not `//`, else `/jobs`).

*YW-1: schema and import*
- **AC-3**: Every job, however created, gets `active = true`, `visible = false`, `masked = true` from database defaults unless the creator sets them, and `masked_company_name` is always exactly `********` (default plus check constraint), whatever the length of `company_name`. `company_name` always equals the current name of the job's employer (kept by database triggers, also when an employer is renamed).
- **AC-4**: `POST /api/marketplace/hr/jobs/import` takes a CSV body (the browser converts `.xlsx` to CSV first, see AC-24). An anonymous caller gets `401`, a signed in non HR user `403`, both before the body is read. A body over 5 MB answers `413 {"error":"file_too_large"}`. The original file name must end in `.csv` or `.xlsx`. With zero rows written and no import run stored, these answer `422` with a plain message: `file_type` (not text: NUL bytes or binary), `file_encoding` (not valid UTF 8; message "Save it as CSV UTF-8 and try again"), `file_empty`, `file_no_rows`, `file_too_many_rows` (over 5,000 data rows), `too_many_columns` (over 40), `missing_headers` (with the list), `duplicate_headers` (with the list). A second import while one is running answers `429 {"error":"import_busy"}`.
- **AC-5**: Headers match after lower casing and removing spaces, underscores and hyphens (`Company Name`, `company_name`, `company-name` are the same). The header must be row 1. Mandatory: `title`, `company_name`, `description`, `engagement_type`, `work_mode`, `city`. Optional: `masked`, `pay_min`, `pay_max`, `pay_unit`, `openings`, `start_date`, `duration_value`, `duration_unit`, `apply_by`, `skills`, `experience_min_years`. Unknown headers are ignored and returned as a warning.
- **AC-6**: Row rules (each failure fails only that row, with a reason naming the column and the rule, never echoing the cell):
  - Cells are trimmed, control characters removed, inner runs of spaces collapsed in single line fields, and a cell over 20,000 characters fails the row. Length limits: `title` 120, `company_name` 120, `description` 10,000, `city` 80, each skill 60, at most 20 skills (split on `;` or `,`).
  - `masked`: `Yes`, `Y`, `True`, `1` map to true; `No`, `N`, `False`, `0` to false; blank to true; case insensitive; anything else fails.
  - `engagement_type`: one of the ten engagement types by slug or label, case insensitive; else fails.
  - `work_mode`: lower cased with spaces, underscores and hyphens removed, must be `onsite`, `remote`, `hybrid` or `any` (stored as `on_site`, `remote`, `hybrid`, `any`); else fails. `city` may be blank only when `work_mode` is remote.
  - `pay_min`, `pay_max`: whole rupees, digits with optional commas and an optional leading `₹`; decimals or other text fail; stored as paise. `pay_min <= pay_max`; `pay_unit` (spec 0006 units) required when either is set.
  - `openings` 1 to 32,767; `experience_min_years` 0 to 60; `duration_value` 1 to 32,767 and `duration_unit` required together.
  - Dates (`start_date`, `apply_by`): `YYYY-MM-DD` or `DD/MM/YYYY`; anything else fails.
  - Too many cells in a row fails it; too few are read as blank.
  - The employer is found by normalised name (lower case, trimmed, spaces collapsed). Found and `approved`: used. Found but not approved: the row fails with `employer_not_approved`. Not found: created `approved`.
  - An unknown `city` or skill becomes a new active tag, created only for rows that passed every other rule, at most 50 new tags per import (more fails the extra rows); a matching tag that is inactive fails the row.
  - Every imported job gets `active = true`, `visible = false`, status `open`, and `masked` from the row.
- **AC-7**: A row is a duplicate when its duplicate key (normalised company, title and city, computed by the database) equals that of an existing job that is not `closed` or `rejected` (reason `Duplicate of job #<ref>`), or of an earlier valid row in the same file (reason `Duplicate of row <n>`); it is skipped. Creating or editing a job by form so that it would duplicate another answers `409 {"error":"duplicate","ref":<n>}`. Imports run one at a time, so two can never insert the same key.
- **AC-8**: Partial success: every valid row is saved even when other rows fail. The whole import is one database transaction; if it fails or the server restarts midway, nothing is saved and no run is stored. Each completed import stores a run (who, when, file name, original kind, row, imported and failed counts, every failed row number with its reason). The screen shows one message: "<N> jobs imported. <M> rows failed." followed by at most the first five failures (row number and reason) and a link to the full log; with no failures, only "<N> jobs imported.". Row numbers are the spreadsheet's own (the header is row 1, the first data row is row 2, blank rows count but are skipped quietly).
- **AC-9**: The full error log can be reopened at `/hr/imports/<id>` and downloaded as CSV (UTF 8 with a BOM, every field in double quotes, inner quotes doubled). Any cell starting with `=`, `+`, `-`, `@`, tab, carriage return, line feed, or the full width `＝`, `＋`, `－`, `＠` is prefixed with `'` (OWASP formula injection guard).

*YW-2: HR editing and flags*
- **AC-10**: HR can create a job, edit every field, and switch Active, Visible and Masked from `/hr/jobs` (inline switches) and `/hr/jobs/<ref>` (edit page). Every save sends the version it read and gets the new version back (the list uses it for the next switch); a stale save answers `409 {"error":"stale_version"}` and the screen asks to reload. Each change logs who, when, and the old and new values. HR sees a job's status read only (no status endpoint in this spec). Turning Active on for a `paused` or `closed` job, or Visible on for a `draft`, `submitted` or `rejected` job, answers `422 {"error":"invalid_transition"}` or `422 {"error":"not_publishable"}` and the screen explains why; Active on for a `filled` job moves it back to `open`.
- **AC-11**: Changing `company_name` on one job moves only that job to the employer with that name (found if approved, created `approved` if new, refused `422 employer_not_approved` otherwise); other jobs keep their employer; `masked_company_name` stays `********`.
- **AC-12**: For everyone without HR rights jobs are read only: no edit control appears, and no answer to them contains `active`, `visible`, `masked`, `masked_company_name`, `status`, `employer_id` or any HR field. Any request under `/api/marketplace/hr/` answers `401` when anonymous and `403` when signed in without HR rights (after the AC-23 check, before anything else).
- **AC-13**: Switching Visible off removes the job from every following non HR list and detail answer. Every marketplace answer carries `Cache-Control: no-store` and `Vary: Cookie`.

*YW-3: visibility, masking, expiry, apply*
- **AC-14 (hidden)**: A job with `visible = false` is absent from the non HR list, and `GET /api/marketplace/jobs/<ref>` answers `404` for non HR callers; the page shows "Job not found". HR sees it everywhere.
- **AC-15 (expired)**: A visible job is *expired* when `active = false`, or its `apply_by` date is before today (India time), or its status is `paused`, `filled` or `closed`. Expired jobs stay in the public list for everyone, greyed, with the exact label "Oops, you just missed this opportunity.", and the tile has no click or keyboard action (not a link, not focusable). The detail page by direct URL renders greyed with the same label and a disabled Apply button.
- **AC-16 (masked, guests)**: For an anonymous caller and a job with `masked = true` (expired or not), list and detail show the company as `********`; the JSON never contains a `company_name` or `companyName` key or the real name; inside the title, description, other text fields and the slug, every occurrence of the company name, and of the name without its legal suffix (`Pvt`, `Private`, `Ltd`, `Limited`, `LLP`, `Inc`, when what remains is at least 4 characters), is replaced by `********`, ignoring case, matching across any spaces, and only as whole words. Guest reads come only from the database view `public_jobs`.
- **AC-17 (signed in)**: A signed in non HR user sees the real `company_name` and the unmasked text on list and detail for every visible job, masked or not.
- **AC-18 (unmasked)**: For a job with `masked = false`, everyone, anonymous callers included, sees the real company name.
- **AC-19 (apply gating)**: Guests can open every visible job's full details; only Apply needs sign in. A guest tapping Apply goes to `/signin?next=/jobs/<ref>-<slug>` and returns to the same job (redirected to its real slug), unmasked, with Apply enabled. `POST /api/marketplace/jobs/<ref>/apply` checks in this order: no session `401`; hidden or unknown `404`; expired `403 {"error":"not_open"}`; missing details, age rule or consent `422`; already applied `409`.
- **AC-20 (apply form)**: The apply form asks only for what is missing: name (if `users.name` is empty), birth date (if empty and the person is not a proven legacy Sera user, spec 0006 AC-4 c; `YYYY-MM-DD`, from 1900 to today), and the required consent tick ("YZI may use my details for this application") when no active `profile_processing` consent exists (stored with its policy version), plus an optional note (max 1,000 characters). Missing items answer `422 details_required` or `consent_required`. A person under 18 is refused with "For now you must be 18 or over to apply. We'll open this to under 18s with a parent's consent soon." and nothing is saved. A second apply answers `409` and the page shows "You've applied". A signed in person's job detail shows `applied` (they have an application on it with `candidate_applied_at` set that is not withdrawn).
- **AC-21 (HR sees applicants)**: HR sees, per job, the applicants (applications with `candidate_applied_at` set) with name, email, phone, note, applied time and status, newest first, paginated. Showing a page writes one `viewed` activity row per application shown (entity `application`, field `email,phone`), in the same transaction as the read; if that write fails, nothing is shown.

*Cross cutting*
- **AC-22**: Lists paginate by cursor (default 20, at most 50). Per IP rate limits (own limiters, not Sera's): job reads 120 a minute; sign in 15 in 10 minutes; apply 20 in 10 minutes (and 20 per user); import 20 an hour per IP and 5 an hour per user. Over the limit answers `429`.
- **AC-23**: Every state changing request under `/api/marketplace/` (any method but GET and HEAD, sign in included) is refused with `403 {"error":"bad_origin"}` unless its `Origin` header is in `SITE_ORIGINS` (a missing or `null` Origin is refused) and it carries the header `X-YZI-Client: web`. Nothing outside `/api/marketplace/` changes (Sera, webhooks and form endpoints keep their current rules). No GET changes state.
- **AC-24 (Excel)**: On `/hr/jobs/import`, a `.xlsx` file (at most 5 MB) is read in the browser (first worksheet, cell values only, no formulas), turned into CSV row for row (blank rows kept, so row numbers match the sheet), and uploaded as CSV with its original name. Date cells become `YYYY-MM-DD` (read in UTC, so no day shift), numbers become plain digits (no exponent, no thousands separators), booleans become `TRUE`/`FALSE`. A sheet over 5,000 data rows or 40 columns is refused in the browser with the AC-4 message. Old `.xls` and any other type are refused. The result is then identical to importing the same data as CSV.

## Decision

**Chosen option**: Option 2: three real flag columns on `opportunities`, guest reads through a masking database view, an HR role on `admin_grants`, a signed cookie session, and Excel converted to CSV in the browser. Full reasoning: see [rationale.md](rationale.md).

Build YW-1 to YW-3 on the spec 0006 tables with additive changes only; keep the status workflow for intake and fill tracking, and let the three flags decide what the public sees.

### Calls made in this spec (recommended, runner up in brackets)

1. **Guest reads come from the view `public_jobs`** (`WITH (security_barrier)`): visible jobs with status `open`, `paused`, `filled` or `closed`; `company` is `masked_company_name` when masked, else `company_name`; the text fields are passed through `mask_company_text` when masked. Guest code reads it with a `prisma.$queryRaw` tagged template with an explicit column list and a mapper, in `server/db/publicJobs.js` only; `expired` is computed in that query with a bound `today` date parameter (so tests can fix the day). A test fails if any guest read path names `company_name` or `companyName` or reads `opportunities`. (Runner up: Prisma typed SQL; needs a live database at generate time and a preview flag; not worth it here.)
2. **Signed in and HR reads use the Prisma models** with projections; non HR projections drop every flag and HR field (AC-12) and add derived `expired`, `canApply`, `applied`.
3. **HR jobs are created in status `open`, with `visible = false`.** Hiding is the flag's job, not `draft`. Side effects: a move to `filled` or `closed` (admin, feature 26) sets `active = false` in the same transaction; Active on for a `filled` job moves it to `open` (logged as `status_changed`); Active on for `paused` or `closed` answers `invalid_transition`; Visible on for `draft`, `submitted` or `rejected` answers `not_publishable`.
4. **`published_at`** is set the first time a job becomes visible.
5. **The HR role is `admin_grants.role`** (`admin`, `hr`), one active grant per user. `resolveViewer` sets `isAdmin` from `role = 'admin'` grants and owners only, `isHr` from `role = 'hr'`, and `canManageJobs`. (Runner up: a separate `role_grants` table; duplicates rules spec 0006 already tests.)
6. **Session**: cookie `__Host-yzi_mp` (in development, when `SITE_ORIGINS`' first entry starts with `http://`, the name is `yzi_mp` without `Secure`; behind Apache the backend sees http, so it never decides from the socket) = base64url JSON `{u, iat, m, seen}` plus an HMAC SHA256 signature with `MARKETPLACE_SESSION_SECRET`, compared in constant time, `HttpOnly; Secure; SameSite=Lax; Path=/`. A fresh cookie is issued at every sign in. `seen` is refreshed (cookie reissued) when more than 1 hour old for HR, admin or owner, more than 1 day old for others. Refused when `now - seen` passes the idle limit (12 hours with HR, admin or owner rights, decided from the database on that request; 30 days otherwise) or `now - iat` passes 90 days. `iat` never moves, so `sessions_revoked_at` keeps working. Sign out clears the cookie but cannot revoke a copied one before it expires (accepted for the pilot). `sendJson` gains an optional headers argument for `Set-Cookie`, `Cache-Control` and `Vary`. (Runner up: a sessions table; per session revoke at one read per request.)
7. **CSRF** on `/api/marketplace/` only: `SameSite=Lax`, a strict `Origin` match against `SITE_ORIGINS`, and the header `X-YZI-Client: web` on every state changing request, sign in included. Google sign in uses the Google Identity Services button in callback mode (the token arrives in page script, then goes to our POST), never redirect mode. (Runner up: a signed double submit token.)
8. **Import mechanics**: the server parses the CSV body with `csv-parse` (sync, `bom: true`, `relax_column_count: true`, `skip_empty_lines: false`, record index for row numbers), validates every row in a pure module, then in one transaction: `SET LOCAL statement_timeout = '60s'`, `pg_advisory_xact_lock(<import key>)` (a second import waits at most 2 seconds via `pg_try_advisory_xact_lock` polling, else `429 import_busy`), load every employer name and matching tag once into maps, create missing employers and tags, insert jobs in batches of 500 with raw `INSERT ... ON CONFLICT DO NOTHING RETURNING id, dedupe_key` (ids generated in code), turn rows missing from `RETURNING` into `Duplicate of job #<ref>` (one follow up select for the refs), insert the run row last (the job FK to the run is `DEFERRABLE INITIALLY DEFERRED`), write one activity row for the import (entity `job_import_run`, actor `hr` or `admin`), commit. (Runner up: preview then confirm, like Flatfile and OneSchema; follow up.)
9. **Excel is converted in the browser** with SheetJS Community Edition 0.20.3 (installed from the SheetJS CDN tarball, never the stale npm `xlsx` 0.18.5), loaded with a dynamic import on the import page only: `read(buf, { type: 'array', cellDates: true, cellFormula: false, cellHTML: false, cellStyles: false, sheetRows: 5002 })`, first sheet, `sheet_to_json(ws, { header: 1, raw: true, blankrows: true, defval: '' })`, then the AC-24 value rules and CSV quoting in `src/utils/xlsxToCsv.js`. The server never opens a ZIP file, so a hostile workbook can at worst slow the HR person's own tab. (Runner up: server parsing with a streaming inflate limit in a child process; more code and still a risk to live Sera.)
10. **CSV parsing stays in process**: a 5 MB CSV parses in well under a second with `csv-parse` sync; no worker needed.
11. **Upload transport**: `application/octet-stream` body with `?name=<original file name>&kind=csv|xlsx` (as `src/utils/r2Upload.js` does), read with a 5 MB limit for this route only; the name is stripped of any path and control characters and cut to 120 characters.
12. **Template**: `public/templates/jobs-import-template.csv` with every header and two example rows, linked from the import page.
13. **Error log download** is generated on request from the stored run.
14. **Duplicate key is a stored generated column**: `lower(regexp_replace(btrim(company_name), '\s+', ' ', 'g')) || '|' || lower(regexp_replace(btrim(title), '\s+', ' ', 'g')) || '|' || coalesce(city_tag_id::text, 'remote')`, with a partial unique index where status is not `closed` or `rejected`. It follows edits and employer renames by itself; the import computes the same key in code only to find duplicates inside one file, and the database stays the judge. A unique violation on form create or edit (Prisma `P2002` on that index) maps to `409 duplicate` with the other job's ref.
15. **`company_name` is set by triggers**: `BEFORE INSERT OR UPDATE OF employer_id ON opportunities` copies the employer's name; `AFTER UPDATE OF name ON employers` updates that employer's jobs. Code never writes `company_name`.
16. **Employer names are unique when normalised**: unique index on `lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))`. The migration fails loudly if existing rows clash (none expected; no live employers on 29 Nov).
17. **Applicant contact views** are logged per application shown (spec 0006 AC-15).
18. **Under 18** is refused for now; the guardian flow stays in spec 0006 slice 2.
19. **Routes** live in new files under `server/marketplace/` and register in `MARKETPLACE_ROUTES`; the router gains path patterns (`/jobs/:ref`, where the ref is the leading digits of `<ref>-<slug>`). `server/index.js` changes only to raise the body limit for the import route, pass headers through `sendJson`, and leave everything else as is.
20. **Cursors** are base64url JSON. Public list: keyset on (`expired` ascending, `coalesce(published_at, created_at)` descending, `id` descending), cursor `{e, p, id}`. HR lists: (`created_at` descending, `id` descending). Applicants: (`candidate_applied_at` descending, `id` descending).
21. **Masking SQL**: `mask_company_text(text, name)` escapes regex characters in `name`, turns its spaces into `\s+`, wraps it in `(?<![[:alnum:]])` and `(?![[:alnum:]])`, replaces case insensitively with `********`, and repeats for the name without a trailing legal suffix when the rest is at least 4 characters. `IMMUTABLE`, `EXECUTE` granted to `yzi_app`. The guest slug is made in code with `opportunitySlug(maskedTitle, cityLabel)`; signed in readers get the stored slug.

## Rationale

Reasoning, options and research: see [rationale.md](rationale.md).

## Feature design

### Data model sketch (additive to spec 0006)

| Table | Change |
|---|---|
| `opportunities` | + `active bool not null default true`, `visible bool not null default false`, `masked bool not null default true`; + `company_name text not null` (set by trigger); + `masked_company_name text not null default '********'` check `= '********'`; + `dedupe_key text` generated always as (call 14) stored, partial unique where status not in (`closed`, `rejected`); + `import_run_id uuid null` FK `job_import_runs` deferrable initially deferred; index (`visible`, `published_at desc`) |
| `employers` | + unique index on the normalised name (call 16); trigger keeping jobs' `company_name` |
| `admin_grants` | + `role grant_role not null default 'admin'` (enum `admin`, `hr`); the one active grant per user rule stays |
| `job_import_runs` (new) | `id uuid` (v7), `created_by_id` FK users, `file_name text`, `file_kind text` (`csv`, `xlsx`), `row_count int`, `imported_count int`, `failed_count int`, `errors jsonb` (`[{row, reason}]`, reasons only), `warnings jsonb` (unknown headers), `created_at`; no `updated_at`; append only (`REVOKE UPDATE, DELETE` from `yzi_app`); index (`created_by_id`, `created_at`) |
| enum `entity_type` | + `job_import_run` |
| enum `actor_kind` | + `hr` |
| view `public_jobs` (new) | call 1; columns: `id`, `ref`, `title`, `description`, `responsibilities`, `qualifications`, `work_hours`, `perks` (masked when `masked`), `company`, `engagement_type_slug`, `engagement_type_label`, `city_label`, `work_mode`, pay fields only when `pay_disclosed`, `openings`, `start_date`, `duration_value`, `duration_unit`, `experience_min_years`, `apply_by`, `published_at`, `created_at`, `inactive` (`not active or status in ('paused','filled','closed')`), skill labels as an array; `SELECT` granted to `yzi_app` |
| function `mask_company_text(text, text)` (new) | call 21 |

In `schema.prisma`, `dedupe_key` is declared `Unsupported("text")?` so Prisma never writes it; the generated column, triggers, view, function, partial and expression indexes are hand SQL (spec 0005 rule 8). `employers.show_name` and `opportunities.masked_label_override` stay but no longer apply to jobs.

### Visibility states (the five YW-3 seed jobs)

| Seed | Flags | Non HR list | Detail (non HR) | Company, guests | Company, signed in | Apply |
|---|---|---|---|---|---|---|
| S1 hidden | `visible = false` | absent | 404 | n/a | n/a | 404 |
| S2a expired, masked | visible, `active = false`, `masked = true` | greyed, "Oops…" | greyed, Apply disabled | `********` | real name | 403 `not_open` |
| S2b expired, unmasked | visible, `active = false`, `masked = false` | greyed, "Oops…" | greyed, Apply disabled | real name | real name | 403 `not_open` |
| S3 live, masked | visible, active, `masked = true` | normal | full | `********` | real name | guests sign in; signed in allowed |
| S4 live, unmasked | visible, active, `masked = false` | normal | full | real name | real name | guests sign in; signed in allowed |

Expired also covers a past `apply_by` and status `paused`, `filled`, `closed`. `draft`, `submitted` and `rejected` are never public. List order: live first, then expired, each newest first.

### State transitions

Spec 0006's opportunity map stands, plus: HR or admin may create in `open` when the employer is `approved` (actor `hr` uses the admin rules for creating and editing jobs only), and the side effects in call 3.

### API surface (prefix `/api/marketplace`; every answer `Cache-Control: no-store`, `Vary: Cookie`)

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/auth/google` | POST | `credential`, `phone?`, `msg91Token?`, `phoneAction?` (`confirm`, `remove`) | `{user}`, sets cookie | public, AC-22, AC-23 | 409 `confirm_phone`/`conflict`, 422 `email_not_verified` |
| `/auth/phone` | POST | `phone`, `msg91Token` | `{user}`, sets cookie | public | 404 `no_account`, 422 `otp_invalid` |
| `/auth/email` | POST | `email`, `name`, `phone`, `msg91Token` | `{user}`, sets cookie | public | 409 `phone_mismatch`/`google_sign_in_required`/`conflict` |
| `/auth/signout` | POST | none | clears cookie | any | none |
| `/me` | GET | cookie | `{user: {id, name, email, roles: {hr, admin, owner}, needs: {name, birthDate, consent}}}` or `{user: null}` | any | none |
| `/jobs` | GET | `cursor?`, `limit?` | `{items: [{ref, slug, title, company, engagementType, city, workMode, pay?, startDate, applyBy, publishedAt, expired}], next}` | public | 429 |
| `/jobs/:ref` | GET | ref | as above plus text fields, skills, openings, duration, experience, `canApply`; signed in adds `applied` | public | 404 |
| `/jobs/:ref/apply` | POST | `note?`, `name?`, `birthDate?`, `consent?` | `201 {applicationId}` | signed in | AC-19 order |
| `/hr/jobs` | GET | `cursor?`, `q?` (title or company), `visible?`, `active?`, `masked?` | rows with flags, `companyName`, status, `version`, applicant count | HR | 401, 403 |
| `/hr/jobs` | POST | job fields, `companyName`, `engagementTypeTagId`, `cityTagId?`, `skillTagIds?`, flags | job with `version` | HR | 409 `duplicate`, 422 |
| `/hr/jobs/:ref` | GET / PATCH | PATCH: `version`, any fields, `active?`, `visible?`, `masked?`, `companyName?` | job with new `version` | HR | 404, 409 `stale_version`/`duplicate`, 422 `invalid_transition`/`not_publishable`/`employer_not_approved` |
| `/hr/jobs/:ref/applications` | GET | `cursor?` | `[{applicationId, name, email, phone, note, appliedAt, status}]` | HR, logged | 404 |
| `/hr/jobs/import` | POST | CSV body, `?name=`, `?kind=` | `{runId, imported, failed, top: [{row, reason}], warnings}` | HR | 401, 403, 413, 422 `file_*`, 429 |
| `/hr/imports` | GET | `cursor?` | runs, newest first | HR | none |
| `/hr/imports/:id` | GET | id | run with all errors | HR | 404 |
| `/hr/imports/:id/errors.csv` | GET | id | CSV (`row,reason`) | HR | 404 |
| `/hr/tags` | GET | `kind` (`engagement_type`, `city`, `skill`), `q?` | active tags | HR | none |
| `/hr/team` | GET / POST | POST: `email`, `role` | holders of `hr` and `admin` | owner (Google session) | 403, 404 `no_account`, 422 `email_not_verified` |
| `/hr/team/:userId` | DELETE | none | revoked | owner | 409 `owner_cannot_be_revoked` |

### Pages (new files in `src/pages/`)

- `/jobs` (`Jobs.jsx`): live tiles link to the detail; expired tiles are a plain `div` with `aria-disabled="true"`, greyed, with the exact label; empty, loading and error states; "Load more" by cursor. Nav item "Find Work".
- `/jobs/:refSlug` (`JobDetail.jsx`): full details; Apply (guests: to sign in; signed in: the apply form with only the missing items; applied: "You've applied"; expired: disabled with the label); a slug that differs from the API's is replaced in the address bar.
- `/signin` (`SignIn.jsx`): Google (callback mode), WhatsApp OTP, typed email plus WhatsApp; reuses `src/utils/googleAuth.js` and `src/utils/msg91.js`; plain messages for every spec 0006 refusal; then `next`.
- `/hr/jobs` (`HrJobs.jsx`, search, filters, inline switches), `/hr/jobs/new` and `/hr/jobs/:ref` (`HrJobEdit.jsx`, with the applicants panel), `/hr/jobs/import` (`HrJobImport.jsx`: template link, file picker, Excel conversion, single result message, recent imports), `/hr/imports/:id` (`HrImportRun.jsx`), `/hr/team` (`HrTeam.jsx`, owners only). Without rights: "You don't have access to this page". The HR nav item shows only with `roles.hr` or `roles.admin`.
- Services (project rule): new `src/services/marketplaceAuthService.js`, `jobsService.js`, `hrJobsService.js`; every call `credentials: 'same-origin'` and header `X-YZI-Client: web`.
- Existing files touched only to add routes (`src/App.jsx`) and the nav items (`src/components/Navbar.jsx`).

### Value sourcing

| Action | Value | Source |
|---|---|---|
| Any request | viewer, `isAdmin`, `isHr`, `canManageJobs` | cookie → `resolveViewer` (spec 0006) with `admin_grants.role` |
| Any request | idle limit | rights from that `resolveViewer` call (call 6) |
| Sign in | identity checks | `verifyGoogleLogin`, `verifyMsg91Token`, `msg91NumberMatches` (`netlify/lib/seraLogin/`), then `signInWithGoogle` / `signInWithPhone` / `signInWithTypedEmail` (spec 0006) |
| Sign in | cookie `iat` | the `revokedAt` returned by the sign in call when set, else now (spec 0006 AC-20 d) |
| `/me` | `needs` | `users.name` empty; `birth_date` empty and not a proven legacy user (spec 0006 AC-4 c, `seraLink.js`); no active `profile_processing` consent |
| Create or import | flags | database defaults; `masked` from the row or form |
| Create or import | `employer_id` | employer by normalised name (call 16) or created `approved` with spec 0006's default `masked_label` |
| Create or import | `company_name`, `masked_company_name`, `dedupe_key` | triggers, default, generated column (calls 14, 15) |
| Import | row number | record index + 1 (header row 1); the browser keeps blank rows for Excel |
| Import | engagement type, city, skill tags | tags by slug or label, case insensitive; new city and skill tags with spec 0006's slug rule |
| Import | pay | AC-6 rule; rupees times 100 |
| Import | top five | first five failures by row number |
| Public list and detail | `expired` | `inactive` from the view, or `apply_by < $today` (`indiaToday()`) |
| Public list | `company` | view (guests) or `opportunities.company_name` (signed in) |
| Detail | `applied` | an application by this viewer's profile with `candidate_applied_at` set and status not `withdrawn` |
| Apply | name, birth date | input, stored on `users` only when empty |
| Apply | consent version | `APPLY_CONSENT_VERSION = '2026-11-29'` in `netlify/lib/marketplace/consentText.js` |
| HR applicants | contacts | `users.name`, `users.email`, `users.phone`, `applications.note`, `candidate_applied_at`, `status` |
| Allowed origins | list | `SITE_ORIGINS` |
| Expired label | text | `EXPIRED_LABEL` constant in `src/` |

### Key invariants

- `masked_company_name = '********'` (check); `company_name` equals the employer's name (triggers).
- `dedupe_key` unique among jobs not `closed` or `rejected` (partial index).
- Normalised employer names are unique.
- The guest path reads only `public_jobs` (test enforced); no non HR answer carries a flag, status, employer id or HR field (projection, test enforced).
- `filled` or `closed` implies `active = false`.
- `job_import_runs` and `activity_log` are append only for `yzi_app`.
- The cookie carries only the user id, `iat`, `seen` and method; rights come from the database on every request.
- An import is all or nothing at the transaction level, partial at the row level.

### Security model

- Roles: guest; signed in user; HR (`hr` grant, verified email); admin and owner (spec 0006).
- HR may: manage jobs and imports, create employers by name (`approved`) and city or skill tags, read applicants of jobs (logged). HR may not: grant roles, read anything spec 0006 limits to admins (candidate profiles, activity log, consents, employers' private fields), or use admin routes added later.
- Every `/hr/*` route: AC-23 check, then 401, then 403. Hidden rows answer 404 to non HR.
- Personal data (India's DPDP Act): applicants' email, phone and birth date. Consent recorded with its version at first apply; contact views logged; import runs keep no cell values; logs never print file contents, names, emails or phones.
- Uploads: the server reads only UTF 8 CSV under 5 MB, in memory, never stored; Excel never reaches the server.
- Cookies: `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`, signed, 12 hour idle for privileged users; Origin and custom header on every marketplace mutation.

### Configuration required

- `MARKETPLACE_SESSION_SECRET`: at least 32 random bytes (base64); signs the cookie. Server `.env` only, name in `.env.example`. Rotating it signs everyone out.
- `SITE_ORIGINS`: comma separated allowed origins, production `https://yziworks.com,https://www.yziworks.com`; development `http://localhost:5173`. The first entry decides the cookie mode (call 6).
- Reused: the Google client id, `MSG91_AUTH_KEY`, `MSG91_WIDGET_ID`, `MARKETPLACE_OWNER_EMAILS`.
- Apache vhost `020` on the BigRock server must forward `/api/marketplace` to `:4005` (on 29 Nov it served the SPA there).
- The marketplace Prisma pool must allow one connection held up to 60 seconds by an import.

### Critical test scenarios

Fixtures (CSV text, large files) are built in memory by the tests; no personal data is committed.

- **Import happy path** (YW-1 QA 1): a CSV with `Masked` Yes, No, TRUE and blank rows: rows have `active` true, `visible` false, `masked_company_name` `********`, right `masked`, employers created approved, new city tags. Verifies **AC-3**, **AC-5**, **AC-6**.
- **Excel**: `xlsxToCsv` on a workbook built in the test (dates, numbers over 1 lakh, booleans, a blank row, a formula cell) gives the expected CSV and row numbers; the server result equals the CSV import. Verifies **AC-24**, **AC-8**.
- **Mixed file** (YW-1 QA 2, 3): 10 valid plus 7 failing rows (3 duplicates of existing jobs, 1 duplicate inside the file, a blank `company_name`, `Masked = Maybe`, a bad engagement type): 10 saved, 7 failures with exact row numbers, response with the counts and first five, run stored; a multi line quoted description does not shift later row numbers. Verifies **AC-6**, **AC-7**, **AC-8**.
- **Error CSV**: `csvSafe` prefixes a synthetic `=cmd` and a full width `＝cmd`, quotes every field, starts with a BOM. Verifies **AC-9**.
- **Refusals** (YW-1 QA 4): empty, `.txt` name, binary body, a cp1252 file with `₹`, missing `title`, duplicate headers, 41 columns, 5,001 rows, a 6 MB body: each refused with its code, zero rows, no run. Verifies **AC-4**.
- **Atomic import**: a failure injected after the second batch leaves no jobs and no run. Verifies **AC-8**.
- **Concurrent imports** (once on real Postgres, PGlite has one connection): two identical imports at once leave one copy; the second waits or answers `import_busy`. Verifies **AC-4**, **AC-7**.
- **Auth guards** (YW-1 QA 5, YW-2 QA 3, sent with valid Origin and header): every `/hr/` method with no cookie 401, a candidate cookie 403; an HR cookie gets 404 or 403 on every spec 0006 admin read; a forged, idle expired (HR 13 hours, candidate 31 days) or pre `sessions_revoked_at` cookie is a guest. Verifies **AC-1**, **AC-2**, **AC-4**, **AC-12**.
- **HR edit** (YW-2 QA 1): edit fields and all three flags, reload, values persist; stale version 409; renaming the company moves only that job; an edit making a duplicate answers 409 `duplicate`; Visible on for a `draft` 422; renaming an employer updates its jobs' `company_name` and the guest masking follows. Verifies **AC-3**, **AC-7**, **AC-10**, **AC-11**.
- **Payload security** (YW-3 unit tests) over seeds S1 to S4 for guest, signed in and HR: guest JSON never contains `company_name`, `companyName`, a flag key, the real name or the suffix-less name (title, description, slug included) for S2a and S3; a short name like "Sales" is not masked inside "Salesforce"; signed in JSON shows names and no flags; HR JSON shows everything; the guest path lint test. Verifies **AC-12**, **AC-14**, **AC-15**, **AC-16**, **AC-17**, **AC-18**.
- **Hidden toggle**: Visible off, then the next guest and signed in reads lose the job (404), with `Cache-Control: no-store`. Verifies **AC-13**, **AC-14**.
- **Expiry** with a fixed `today`: `active` false, `apply_by` yesterday, status `filled` each expired; apply 403 `not_open`; the tile is not focusable and shows the exact label. Verifies **AC-15**, **AC-19**.
- **Apply flow** (YW-3 QA 5 to 7): guest Apply goes to sign in and back to the job unmasked; checks run in AC-19 order; missing birth date 422 `details_required`; under 18 refused with the message; no consent 422; second apply 409; `applied` shows. Verifies **AC-19**, **AC-20**.
- **Applicants**: HR sees contacts; one `viewed` row per application shown; a failing log write shows nothing. Verifies **AC-21**.
- **Team**: an owner on Google grants `hr`; that user imports but cannot open `/hr/team`; a typed email user cannot be granted; an owner on WhatsApp gets 403. Verifies **AC-1**.
- **Origin and limits**: a marketplace POST from another origin, with no Origin, or without the header answers 403 `bad_origin`; a Sera endpoint is unaffected; the 21st apply in ten minutes answers 429. Verifies **AC-22**, **AC-23**.

## Changes to spec 0006

- AC-12's masking for opportunities is replaced by AC-16 to AC-18: per job `masked`, guests only, `********`; `employerDisplay`, `employers.show_name` and `masked_label_override` no longer apply to jobs. The old `listPublic` and the guest branch of `getByRef` are removed (guests use `publicJobs.js`), so no path follows the old rule.
- "Public" (call 4) becomes: visible and status `open`, `paused`, `filled` or `closed`; "can apply" becomes: public and not expired.
- AC-5's `not_open` moves from `422` to `403`.
- AC-17: `isAdmin` counts only `role = 'admin'` grants; the new `hr` role is narrower.
- HR (not only admins) may create employers, always `approved`, logged with actor `hr`.
- `admin_grants` gains `role`; `actor_kind` gains `hr`; `entity_type` gains `job_import_run`; employer names become unique when normalised.

## Build plan

Tracer Bullet: slice A runs one real thread on the live site (HR imports a CSV and makes a job visible, a guest browses, signs in, applies, HR sees the applicant); later slices thicken one strand each in Jira order.

**Slice A: the thread**
1. Migration `hr_jobs_enums` (the `ALTER TYPE ... ADD VALUE` changes and `grant_role`, alone, since new enum values cannot be used in the same transaction), then migration `hr_jobs`: columns, triggers, generated `dedupe_key` with its partial unique index, employer name index, `job_import_runs` with `REVOKE`, the deferrable FK, check, function, view, and explicit `GRANT`s to `yzi_app`. Satisfies **AC-3**, **AC-7**, **AC-16**.
2. Pure modules in `netlify/lib/marketplace/`: `jobVisibility.js` (`isPublicJob`, `isExpired`, `canApply`), `sessionCookie.js` (sign, verify, refresh, idle rules), `jobImport.js` (headers, row rules, in file duplicates, CSV only), `csvSafe.js`, `consentText.js`, `names.js` (normalise, legal suffix); update `projections.js` (signed in and HR job projections) and `transitions.js` (create in `open`, call 3 side effects). Unit tests for each. Satisfies **AC-2**, **AC-5**, **AC-6**, **AC-9**, **AC-10**, **AC-12**, **AC-15**, **AC-17**.
3. `server/db/`: `viewer.js` (`isAdmin` by role, `isHr`, `canManageJobs`); `admins.js` (`role`, change role); `opportunities.js` (HR create and edit, flags, company move, `P2002` to `duplicate`, remove old guest paths); `publicJobs.js` (guest list and detail over the view); `applications.js` (`canApply`, AC-19 order, details and consent, `listForJobHr` with logged views); `jobImports.js` (call 8). Repository tests on PGlite. Satisfies **AC-1**, **AC-3**, **AC-7**, **AC-8**, **AC-10**, **AC-11**, **AC-14**, **AC-16**, **AC-19**, **AC-20**, **AC-21**.
4. Router and routes in `server/marketplace/`: path patterns, cookie reading and refresh, AC-23 check, `/hr/` guard, `no-store` headers, rate limiters, `sendJson` headers; routes `auth/*` (incl. `signout`), `me`, `jobs`, `jobs/:ref`, `jobs/:ref/apply`, `hr/jobs` (GET, POST), `hr/jobs/:ref` (GET, PATCH), `hr/jobs/:ref/applications`, `hr/jobs/import`, `hr/imports`, `hr/imports/:id`, `hr/imports/:id/errors.csv`, `hr/tags`, `hr/team` (GET, POST, DELETE); `server/frontendContract.test.js` entries; the template file. Satisfies **AC-1**, **AC-2**, **AC-4**, **AC-8**, **AC-9**, **AC-12**, **AC-13**, **AC-21**, **AC-22**, **AC-23**.
5. Pages and services for the thread: `SignIn`, `Jobs`, `JobDetail` (apply form), `HrJobs` (list and switches), `HrJobImport` (CSV upload and the result message), `HrTeam`; routes and nav. Satisfies **AC-1**, **AC-2**, **AC-8**, **AC-10**, **AC-14**, **AC-15**, **AC-19**, **AC-20**.
6. Server: set `MARKETPLACE_SESSION_SECRET` and `SITE_ORIGINS`, add the Apache rule, deploy backend then frontend, run the thread on the live site with a test HR user and seeds S1 to S4. Satisfies **AC-2**, **AC-13** to **AC-19**.

**Slice B: YW-1 complete**
7. Excel: SheetJS from the CDN tarball, `src/utils/xlsxToCsv.js` with its tests, wired into `HrJobImport`; `HrImportRun` page (full log, download) and the recent imports list. Satisfies **AC-8**, **AC-9**, **AC-24**.

**Slice C: YW-2 complete**
8. `HrJobEdit` (create and edit every field, tag pickers, company name, flags, stale version, `duplicate`, `not_publishable` and `invalid_transition` messages) with the applicants panel. Satisfies **AC-10**, **AC-11**, **AC-21**.

**Slice D: YW-3 hardening and evidence**
9. The payload security suite over S1 to S4 for guest, signed in and HR; the guest path lint test; UI tests for the expired tile and detail; the concurrent import check on the server's Postgres. Then the YW-1 to YW-3 QA steps on the live site, with evidence in `verify.md`. Satisfies **AC-4**, **AC-7**, **AC-12** to **AC-19**.

## Consequences

**Positive**:
- Matches Anurag's three cards one for one, so the Jira QA steps run as written.
- Masking cannot be forgotten in code: guests read a view that never returns the name, and the database keeps names and duplicate keys in step.
- The marketplace gets a real sign in, reused by every later feature.
- HR works without seeing everything; the server never opens an Excel file, so imports cannot endanger live Sera interviews.

**Negative / tradeoffs**:
- Flags and status both describe a job's public state; the call 3 rules keep them aligned and each needs a test.
- Signed in users see every company name (YW-3, the owner chose to follow Jira), so masking only hides names from anonymous visitors.
- Masking in text catches the exact name and the name without a legal suffix, not nicknames or abbreviations an employer may use.
- Two query styles (raw SQL for guests, Prisma models for the rest).
- No preview before an import commits; imported jobs start hidden, so a wrong sheet never goes public, but HR must clean it up.
- Imports run one at a time and hold a connection for up to 60 seconds.
- A copied cookie works until its idle or absolute limit; sign out cannot revoke it.

**Neutral**:
- New dependencies: `csv-parse` (server) and SheetJS CE 0.20.3 (browser, lazy loaded).
- New secret `MARKETPLACE_SESSION_SECRET`, new `SITE_ORIGINS`, new Apache rule.
- Spec 0006 tests that expect `422 not_open`, employer level masking, or `isAdmin` from any grant change with it.

## Follow-up

- [ ] Consider an import preview step (validate, show, then confirm), as Flatfile and OneSchema do, after the pilot.
- [ ] Feature 26 owns `filled` and `closed` moves and must keep call 3's side effects.
- [ ] Guardian consent for under 18 applicants comes with spec 0006 slice 2 (features 21, 22).
- [ ] Feature 20 (SEO): expired job pages answer 200 with the "Oops" notice, so their JobPosting markup needs a past `validThrough` or none, as Google requires.
- [ ] Recheck SheetJS's advisories page before each upgrade; keep it pinned in `package-lock.json`.
- [ ] Add the `/api/marketplace` Apache rule to the cutover notes in `docs/`.
- [ ] Update `server/AGENTS.md` (session cookie, `/hr/` guard, `public_jobs` rule) after the build (`/sync`).
