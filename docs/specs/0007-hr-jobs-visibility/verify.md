# Verify: Jira YW-4 HR jobs · spec 0007 · updated 2026-11-29
_Steps derived from spec 0007 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._
_Local run on 29 Nov 2026 (PGlite dev database, `npm run dev`, Chrome): steps marked (local ✓) passed there; the live run is still owed._

## UI / manual (live site, https://yziworks.com)
- [ ] Owner signs in with Google, opens /hr/team, gives `hr` to a team member's Google account → listed as HR; that person sees "HR" in the nav → AC-1
- [ ] A typed email (WhatsApp) account cannot be given a role → "never signed in with Google" message → AC-1
- [ ] Sign in with Google, WhatsApp alone, and email plus WhatsApp; /signin?next=/jobs/… returns to that job → AC-2 (local ✓ with the developer sign in)
- [ ] As HR, /hr/import: upload a CSV with Masked Yes and No rows → jobs exist with Active on, Visible off, masked as the rows say; company shows `********` in the HR row's masked name → AC-3, AC-5, AC-6 (local ✓)
- [ ] Upload a second CSV with 5 new rows, 3 duplicates of step above, 4 broken rows → one message "5 jobs imported. 7 rows failed." with the first five failures and a link; /hr/imports/<id> lists all 7; "Download failed rows" gives a CSV → AC-7, AC-8, AC-9 (local ✓ with a smaller file)
- [ ] Upload the same data as .xlsx (with a date cell) → same result, dates not shifted → AC-24 (local ✓)
- [ ] Upload an empty file, a .txt, and a CSV saved as "CSV (Comma delimited)" with ₹ in it → each refused with its message, nothing imported → AC-4
- [ ] /hr/jobs: switch Active, Visible, Masked on a job, reload → kept; edit a field on /hr/jobs/<ref> and save → "Saved." → AC-10 (local ✓)
- [ ] Change one job's company name → only that job moves; masked name stays `********` → AC-11
- [ ] Seed S1 to S4 (hidden; expired masked; expired unmasked; live masked; live unmasked). In a private window: S1 absent and its URL says "Job not found"; S2 tiles greyed with "Oops, you just missed this opportunity.", not clickable, Tab key skips them; S2 URL greyed with Apply disabled; S3 shows `********` in list and detail; S4 shows the name → AC-14 to AC-16, AC-18 (local ✓ for list, masking, expired tile)
- [ ] DevTools Network in the private window: no list or detail JSON contains `company_name`, `companyName` or the real name of S2a or S3 → AC-16
- [ ] Sign in as a candidate: S3 shows the real name; Apply works on S3 and S4, stays disabled on S2 → AC-17, AC-19
- [ ] First apply asks for date of birth and the consent tick (and name only if missing); a 2012 birth date shows the under 18 message; a valid one shows "You've applied"; applying again keeps "You've applied" → AC-20 (local ✓)
- [ ] As HR, the job's page lists the applicant with email, phone and note → AC-21 (local ✓)
- [ ] Switch Visible off on S3 → the next guest and candidate reload no longer show it → AC-13

## Commands
- [ ] `npm test` → 0 failed (includes server/db/hrJobs.test.js, server/marketplace/routes.test.js, netlify/lib/marketplace/hrJobs.test.js, server/xlsxToCsv.test.js) → AC-1 to AC-24 (local ✓: 429 pass)
- [x] `curl -s -X POST https://yziworks.com/api/marketplace/hr/jobs/import` → 403 bad_origin; with `-H 'Origin: https://yziworks.com' -H 'X-YZI-Client: web'` → 401 sign_in_required → AC-12, AC-23 (live ✓ 29 Nov, build 49cac3b+local-20261129-2019: `{"error":"bad_origin"}`, then `{"error":"sign_in_required"}`)
- [x] `curl -sI https://yziworks.com/api/marketplace/jobs` → `Cache-Control: no-store`, `Vary: Cookie` → AC-13 (live ✓ 29 Nov: HTTP 200, both headers, `{"items":[],"nextCursor":null}`; deploy smoke check passed on every marketplace route)
- [ ] On the server's Postgres: two identical imports at once → one copy of each job, the other run lists duplicates or answers import_busy → AC-7
- [ ] Sign in cookie on the live site is `__Host-yzi_mp`, HttpOnly, Secure, SameSite=Lax → AC-2
- [ ] 121 job list requests in a minute from one IP → 429 → AC-22

## Value sourcing checks
- [ ] Expired by date: a job with apply_by = yesterday shows expired; one with apply_by = today does not (India time, check after 18:30 UTC) → `expired` source
- [ ] Rename an employer (admin) → its jobs' company name follows, masking still hides the new name → `company_name` trigger
- [ ] An HR session idle 13 hours is signed out; a candidate's is not → idle limit source

## Acceptance-criteria coverage
- AC-1 team steps · AC-2 sign in steps and cookie · AC-3 to AC-9 import steps · AC-10, AC-11 edit steps · AC-12, AC-23 curl · AC-13 visible off, headers · AC-14 to AC-19 S1 to S4 · AC-20 apply form · AC-21 applicants · AC-22 rate limit · AC-24 Excel
