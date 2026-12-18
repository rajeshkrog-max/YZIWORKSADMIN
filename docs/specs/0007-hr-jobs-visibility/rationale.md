# 0007. Rationale and record

Decision record for [index.md](index.md). `/develop` does not need this file.

## Context

> ⚠️ Premise note: the Jira cards (28 Nov) and spec 0006 (27 Nov) disagree on who may see a masked company name, how the mask looks, how a job's public state is stored, and whether closed jobs stay visible. Building either one as written would fail the other's checks. The owner resolved each conflict on 29 Nov in favour of the cards (the newer product call by Anurag, who owns product scope), with spec 0006's text masking kept as an extra. The owner confirmed again on 29 Nov to follow Jira on every point, including signed in users seeing every name and `403` for an expired apply.

The 23 Nov plan wants guests to browse real jobs, candidates to apply after signing in, and YZI to load employer requirements, all by 1 Dec. On 29 Nov the marketplace had its database and data model (specs 0005, 0006) but no route, no page and no sign in session: Sera's login does not issue a session the marketplace can use. Anurag's three Jira stories (YW-1 to YW-3) describe the first usable thread: HR loads jobs in bulk, controls three flags per job, and the public board follows them, with masking enforced in the database.

Forces:
- **Personal data** (India's DPDP Act): applicants' email, phone and birth date. Consent must be recorded and contact views audited (spec 0006 AC-15).
- **Live system**: the backend also runs paid Sera interviews; a bad upload must never stall it.
- **Small team, one week**: reuse the spec 0006 repositories, the Sera login helpers (Google, MSG91) and the existing deploy; add no new service.
- **Untrusted files**: business team spreadsheets from Excel and Google Sheets, with all their quirks, and the usual upload attacks (wrong type, zip bombs, formula injection).
- **Jira QA steps** check the jobs table directly (flag columns, `masked_company_name`) and the raw network JSON, so the shape of the data is itself a requirement.

## Options considered

### Option 1: Map the flags onto spec 0006's status

No new columns: hidden is `draft`, live is `open`, expired is `closed`; the HR screen shows three switches that change the status.

**Pros**: one source of truth for a job's state; no schema change.
**Cons**: fails the cards' QA (no `active`, `visible`, `masked` or `masked_company_name` columns); masking stays per employer, not per job; `closed` is final, so an expired job could never be reopened.

### Option 2: Real flag columns beside the status, a masking view for guests (chosen)

Add the three flags and the two name columns as Jira describes; keep status for intake and fill tracking with side effects that keep both aligned; guests read a database view that already holds the masked values.

**Pros**: matches the cards one for one; masking cannot be forgotten in code, because the guest path cannot read the name; reuses every spec 0006 rule for applications and logging.
**Cons**: two descriptions of public state (flags and status) need side effect rules and tests; a second query style (typed SQL) for the guest path; `company_name` is a copy that must follow the employer.

### Option 3: Flags replace status

Drop the status workflow for jobs; only the flags decide.

**Pros**: simplest model today.
**Cons**: employer submitted requirements, rejection and `filled` (features 25, 26, 30, 31) would need the workflow rebuilt later, a breaking change spec 0006 was designed to avoid.

### Sub decisions

- **HR role**: a `role` on `admin_grants` (chosen) versus reusing admin (every importer would see all candidate data) versus a new grants table (duplicates tested rules).
- **Session**: signed `__Host-` cookie (chosen) versus a sessions table (one more read per request, finer revoke) versus a token in `localStorage` (readable by any injected script).
- **Where Excel is read**: in the HR person's browser, converted to CSV before upload (chosen) versus on the server with a streaming inflate limit in a child process versus CSV only. The cross check found that ZIP directory sizes can lie and that a worker's heap cap does not limit the buffers unzipping uses, so server side parsing could still take down the backend that runs live Sera interviews.
- **XLSX library**: SheetJS CE 0.20.3 from the CDN (chosen) versus ExcelJS (open decompression bomb CVE in 4.4.0) versus read-excel-file (no known CVEs, but no decompression limits found and a smaller user base).
- **CSV parser**: `csv-parse` (chosen; the most used server side Node parser, BOM option, line info) versus Papa Parse (browser first) versus fast-csv (smaller).
- **Import flow**: commit then report (chosen, as in the card and HubSpot) versus validate, preview, then confirm (Flatfile, OneSchema).

## Rationale

Option 2 is the only one that passes Anurag's QA steps as written while keeping spec 0006's workflow for the features after 1 Dec. The cards say masking must be enforced at the database layer; a view that returns `********` and already masked text makes that literally true and lets a test prove the guest path never reads the real name. Keeping status avoids a breaking change when employers start submitting requirements (features 30, 31), which was the reason spec 0006 designed the whole model up front.

The HR role exists because the people loading jobs (the business team) should not see every candidate's personal data; a `role` column reuses spec 0006's grant rules (verified email, owner on Google, one active grant, logging) with one additive change.

The session follows OWASP's cookie guidance: `HttpOnly`, `Secure`, explicit `SameSite`, the `__Host-` prefix, server side limits, a fresh session at sign in. Because SameSite is only defence in depth, every state changing request also needs a matching `Origin` and a custom header. The 30 day idle limit is a product choice for candidates (job boards keep members signed in); HR, admin and owner sessions get a 12 hour idle limit, as OWASP advises shorter limits for privileged users, and rights are checked fresh on every request.

For files, the research found ExcelJS has an unfixed zip bomb CVE, and the npm `xlsx` package is a stale SheetJS release with known CVEs. SheetJS CE 0.20.3 from SheetJS's own CDN has both fixes, but no parser was found with built in decompression limits, and the cross check showed a server side guard would be leaky. Converting Excel to CSV in the HR person's browser keeps the business team's workflow (they pick their `.xlsx`) while the server only ever reads plain UTF 8 CSV.

The cross check (another model, 29 Nov) also found that any `admin_grants` row made a user an admin, that the import's run record could not be written with the planned constraints, and that a copied company name and a code computed duplicate key could go stale. These are closed by counting only `role = 'admin'` as admin, one transaction per import with a deferred foreign key, database triggers for `company_name`, and a generated column for the duplicate key. `csv-parse` is the most used server side Node CSV parser and handles Excel's BOM. Commit then report matches the cards and HubSpot's importer; a preview step (Flatfile, OneSchema) is a reasonable later improvement, and the risk without it is small because imported jobs start hidden.

Confidential employers: Indeed discourages generic or confidential company names, and no source was found on whether major boards show the real name to signed in users. Showing it to every signed in user is Anurag's product call (YW-3), which the owner chose to follow.

### Research summary (29 Nov 2026)

- **Bulk import pattern** across importers: a template, header checks, a hard size and row cap up front, valid rows committed, a summary, and a downloadable error file with row and reason; duplicates skipped by a key. HubSpot commits then reports and offers error rows as a download; OneSchema based importers show success with a downloadable file of rejected rows; Indeed's bulk uploader lists required and optional columns with per field error rules and tells users to format columns as text.
- **CSV**: `csv-parse` has about 5.6 million weekly downloads against about 2.1 million for Papa Parse and about 0.7 million for fast-csv (Feb 2026), and has a documented `bom` option.
- **XLSX**: SheetJS CE is published at cdn.sheetjs.com (0.20.3); npm `xlsx` stays at 0.18.5. CVE-2023-30533 (prototype pollution) is fixed in 0.19.3 and CVE-2024-22363 (ReDoS) in 0.20.2. ExcelJS through 4.4.0: CVE-2026-78206, decompression without limits (CVSS 8.7).
- **Formula injection** (OWASP): cells starting `=`, `+`, `-`, `@`, tab, CR, LF (and full width forms in some locales) run as formulas; quote every field and prefix risky ones with `'`.
- **Expired jobs** (Google): an expired posting must have a past `validThrough`, a 404 or 410, or no JobPosting markup.
- **Apply gating**: LinkedIn lets guests view public job pages and asks members to sign in to apply.
- **Sessions and CSRF** (OWASP): `HttpOnly`, `Secure`, explicit `SameSite`, `__Host-` prefix, new session at sign in; SameSite is defence in depth only; verify `Origin` (refuse missing or `null`) and require a custom header on state changing requests; protect the sign in request too.

## References

**Project sources**
- `AGENTS.md` (rules: services layer, cost control, secrets, deploy, the `application/octet-stream` upload rule) and `server/AGENTS.md`.
- Spec 0006 (data model, AC-5, AC-12, AC-15, AC-17, AC-20, the sign in paths), spec 0005 (Postgres and Prisma rules).
- Jira YW-1, YW-2, YW-3 under epic YW-4 (youngzoneindia.atlassian.net), read on 29 Nov.
- `docs/New features till 30/YZI_Works_Product_Team_Phase_1_Phase_2_Plan.pdf` (Phase 1 items 1, 4, 5, 6).
- Existing helpers: `netlify/lib/seraLogin/` (`verifyGoogleLogin`, `verifyMsg91Token`, `createRateLimiter`, `clientIp`), `src/utils/googleAuth.js`, `src/utils/msg91.js`.

**Practices and standards**
- Deny by default, server side authorization on every request.
- Audit trail for access control and personal data views.
- Validate uploads by content and size; treat parsed content as untrusted; keep risky parsing (ZIP based Excel) off the shared server.
- OWASP session management and CSRF prevention; OWASP CSV injection.
- Commit then report import with a downloadable error file.

**Links** (opened and confirmed on 29 Nov 2026)
- [Indeed, bulk uploader spreadsheet](https://in.indeed.com/help/employers/articles/bulk-uploader-creating-your-spreadsheet)
- [HubSpot, troubleshoot import errors](https://knowledge.hubspot.com/import-and-export/troubleshoot-import-errors)
- [PkgPulse, papaparse vs csv-parse vs fast-csv (2026)](https://www.pkgpulse.com/guides/papaparse-vs-csv-parse-vs-fast-csv-parsing-2026)
- [SheetJS, Node.js installation](https://docs.sheetjs.com/docs/getting-started/installation/nodejs)
- [SheetJS advisory CVE-2024-22363](https://cdn.sheetjs.com/advisories/CVE-2024-22363.html)
- [VulnCheck, ExcelJS unbounded XLSX decompression](https://www.vulncheck.com/advisories/exceljs-through-uncontrolled-resource-consumption-via-unbounded-xlsx-decompression)
- [OWASP, CSV Injection](https://community.owasp.org/attacks/CSV_Injection)
- [Google Search Central, job posting structured data](https://developers.google.com/search/docs/appearance/structured-data/job-posting)
- [Indeed, generic or confidential company names](https://in.indeed.com/help/employers/articles/policy-generic-or-confidential-company-name)
- [Indeed, unavailable jobs](https://in.indeed.com/help/employers/articles/unavailable-jobs-on-indeed)
- [OWASP, Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP, CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
