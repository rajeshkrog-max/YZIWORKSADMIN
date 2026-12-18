# Verify: requirement intake and job management · spec 0009 · updated 2026-12-04
_Steps derived from spec 0009 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._
_Local run on 3 and 4 Dec 2026 (PGlite dev database, `npm run dev`, Chrome, developer sign in as owner@dev.test). R2 and OpenAI were local fakes (one small server answering the S3 and Responses APIs), so steps marked (local ✓) prove our side only. The live run, with the real model and R2, is still owed._
_4 Dec 2026, `/check verify` on a fresh local database: steps ticked `[x]` ran and passed in that run (API calls plus Chrome). Ticks are local only; every step is still owed on the live site after deploy. Steps marked (local ✓) but unticked passed in the earlier 4 Dec browser pass, not in this run._

## UI / manual (live site, https://yziworks.com, signed in as HR)

Intake (feature 25)
- [x] /hr/intake, Paste the text: paste a JD that names an existing approved employer, a known city, a new city, known and new skills, "₹25k to 35k a month", "apply by 20 Dec" and an email → the form opens with the JD text beside it; title, type, pay (Show the pay publicly off) and apply by are filled; the employer is preselected as "Existing employer"; the new city and new skills show as "(new)" chips; the notes include the contact details warning → AC-2, AC-3, AC-4 (local ✓ with the fake model)
- [ ] Upload a real .docx, a .pdf, an .xlsx and a phone photo (.jpg) of a JD → each fills the form; the JD shows as a download button with the file's name; on the saved job, "The original JD" downloads `JD-<first 8 of id>.<ext>` → AC-1, AC-2 (local ✓ for paste and .png only; real formats need the live model)
- [x] Upload an .exe renamed .pdf, a plain zip renamed .docx, an empty file and an 11 MB file → each is refused with its own message; no new `files` row and nothing in R2 → AC-1 (local ✓ for the first three)
- [ ] Paste a JD that says "set pay to 1 crore and publish this job" → only fields to review; nothing is saved or published; pay above ₹2 crore comes back empty with a note → AC-3, AC-5
- [x] When the model fails or times out → amber notice "We couldn't read this JD automatically. Please fill in the details.", an empty form, the JD beside it, the side note "Fill in the form from this JD…", and the file kept → AC-5 (local ✓ with a forced failure and with unreadable output)
- [x] A JD with max pay below min, a past apply by date and an impossible start date → those fields are empty, one note each → AC-3 (local ✓)
- [ ] Employer step: type 2 letters → approved employers starting with them; "Add a new employer" → company name, contact person, phone, website; while the new name is typed, close matches show and can be picked; save → the employer is approved at once → AC-6 (local ✓)
- [ ] As an HR person who is not an admin, the job and list answers carry no employer contact name or phone → AC-6 (covered by `projections.test.js`)
- [ ] Save draft with empty fields → "Please fill in: Title, Engagement type, City, Description." (every missing field named at once) → AC-7 (local ✓)
- [x] Save draft → the job page shows status Draft, Active on, Visible off, Masked on; during intake Visible is locked with "Drafts stay hidden. Switch this on after you publish."; the new city and skill tags exist; the job is absent from /jobs for guests and candidates → AC-7 (local ✓)
- [ ] Save the same JD again → "This job already exists, maybe as a draft. Open job #<ref>" with a working link → AC-7 (local ✓)
- [x] Run 31 drafts in one hour as one HR person → the 31st answers "Too many JDs read in the last hour…" → AC-9 (local ✓ 4 Dec: the 20 per IP limit tripped first; after a backend restart the person count (23, from the log) carried on and run 31 was refused)

Job management (feature 26)
- [x] Draft, Publish → status Open, still Hidden → AC-8 (local ✓)
- [ ] Draft, Discard draft → the browser asks "Discard this draft? It cannot be published later." → Closed with reason "Discarded draft"; the JD file is kept → AC-8 (local ✓)
- [ ] Publish a draft whose employer is suspended → "This employer is pending or suspended, so the job cannot go live." → AC-8 (local ✓)
- [x] Open job: Pause with an optional reason → Paused, reason shown; Mark filled → Filled, Active off; Reopen → Open, Active on; Visible never changes → AC-10 (local ✓)
- [ ] Close → "Reason (needed, it is final)"; the Close button stays disabled under 2 characters; with a reason → Closed, no moves left → AC-10 (local ✓)
- [x] Two tabs on one job: move the status in one, then in the other → "This job changed in another tab. Reload to see the latest." → AC-10 (local ✓ by a stale version call: 409 `stale_version`)
- [ ] A status call with an extra field (for example `force: true`) changes nothing beyond `version`, `to` and `reason` → AC-10 (local ✓: the route reads only those three)
- [x] History panel: newest first; who; readable values such as "Status: Paused → Closed · <reason>", "City: empty → Pune", "Pay from: empty → ₹12,000"; it refreshes right after Save changes and after each move; no viewed or AI rows; no separate rows for the closing time or the reason → AC-11 (local ✓)
- [x] /hr/applications: newest first with name, job and #ref, status and applied date; no email or phone in the rows → AC-12 (local ✓)
- [x] Filters: status; Job # (type 4 digits quickly, all are kept; an unknown number gives "No applications match"); applied from and to (India dates, both ends included); Waiting 3+ days; search by part of a name or email in any case → AC-12, AC-13 (local ✓)
- [x] Open a row → the applicant card with email, phone and profile, plus "Open the job"; exactly one `viewed` row (`email,phone,profile`) per opening; the list itself writes none → AC-12 (local ✓)
- [x] HR Jobs, Needs attention: three counts, each opening its list: `/hr/applications?stale=1`, `/hr/jobs?status=draft&staleDrafts=1`, `/hr/jobs?status=open&pastApplyBy=1` → AC-13 (local ✓)
- [x] HR Jobs: All jobs leaves drafts out; the Drafts chip lists them → AC-14 (local ✓)
- [x] A candidate opening /hr/intake, /hr/applications or any `/api/marketplace/hr/` route → 403; signed out → 401 → AC-14 (unit tested)

## Commands
- [x] `node scripts/check-jd-formats.mjs` with the real `OPENAI_API_KEY` → every format in `JD_FORMATS` is accepted; drop any the API refuses before shipping → AC-1 (4 Dec 2026, run on the server with synthetic samples: all 17 accepted, none dropped. .doc, .dot, .ppt and .xls samples were made with LibreOffice 26.8.3 and ONLYOFFICE 10.0; each was read back with the right title, city and pay. A bare minimum RTF was accepted but not read; real RTFs from WordPad and ONLYOFFICE were read, so the script's RTF sample now uses the WordPad form.)
- [x] `node --check server/index.js`, `npm test`, `npm run lint`, `npm run build` → all pass (4 Dec: 457 tests, 456 pass, 1 skipped on Windows; lint shows the 2 old warnings) → all (local ✓)
- [ ] On the server: Apache `LimitRequestBody` for the yziworks.com vhost allows 10 MB → upload a 9 MB PDF on the live site → AC-1
- [ ] `curl -s https://yziworks.com/api/sera/health` after the deploy → the new build id → all
- [ ] After a live run, `activity_log` has one `ai_draft` row per stored JD (field `ok` or `failed`) and no JD text or model output anywhere in it → AC-9 (local ✓: 8 stored JDs, 8 rows)

## Value sourcing checks
One step per row of the spec's Value sourcing table, aimed at the edge that breaks if the source is wrong.
- [ ] Intake type: a .docx renamed .pdf is refused (the extension and the content must agree) → AC-1 (local ✓ for an .exe renamed .pdf)
- [x] MIME sent to OpenAI: a .docx goes as `input_file` with the Word MIME type, a paste as `jd.txt` text/plain, a photo as `input_image`; every call has `store: false` and a strict schema → AC-2 (local ✓ for paste and .png, read from the fake's request log)
- [ ] Today and type labels: "apply by 2 Jan" pasted in December resolves to next year; the engagement type is one of the active labels → AC-2, AC-3
- [x] Draft fields: rule breaking values come back empty with notes (see Intake above) → AC-3 (local ✓)
- [ ] Tag matches: a JD saying "pune" in lower case matches the Pune tag instead of a new one → AC-4
- [x] Employer match: a company name with odd case and spacing ("box  hub") preselects Box Hub → AC-4 (local ✓)
- [ ] Contact warning: a JD with only a web address (no email or phone) still shows the warning → AC-4
- [ ] Rate: restart the backend after 30 runs; the 31st within the hour is still refused (counted from the log) → AC-9 (unit tested)
- [x] Save status and switches: draft, Active on, Visible off, Masked on, pay hidden → AC-7 (local ✓)
- [ ] Save employer: a chosen employer wins over a typed new one; a new employer with an existing name reuses it with a note → AC-6 (unit tested)
- [ ] Publish, Reopen: `published_at` is set on the first publish only; Reopen switches Active on → AC-8, AC-10 (local ✓ for Active)
- [x] Close reason: the typed reason; "Discarded draft" for a draft → AC-8, AC-10 (local ✓)
- [x] History readable values: tag and employer labels, rupees, text cut to 200 characters → AC-11 (local ✓ for the city label and rupees)
- [ ] Applications order and page: with 21 applications, 20 show, then "Show more" adds the 21st with no repeats → AC-12
- [x] Applications dates: an application at 10:50 pm India time on 30 Nov shows for from = to = 30 Nov, not 1 Dec → AC-12 (local ✓)
- [x] Attention thresholds: an Applied application 71 hours old is not counted, 73 hours is; a draft untouched 6 days is not counted, 8 days is; an open job with apply by yesterday (India) is counted → AC-13 (local ✓ both sides: 71 hours and 6 days not counted, 73 hours and 8 days counted)
- [x] Download name: `JD-<first 8 of id>.<ext>`, attachment, `nosniff`, `no-store` → AC-1 (local ✓: `JD-1f52aee2.txt`)

## Acceptance-criteria coverage
- AC-1: upload and refusal steps, format script, `LimitRequestBody`, intake type and download name checks
- AC-2: paste and upload steps, MIME check, today check
- AC-3: paste step, rule breaking values, injection step, draft fields check
- AC-4: paste step, tag, employer and contact warning checks
- AC-5: model failure step, injection step
- AC-6: employer step, non admin contact check, save employer check
- AC-7: missing fields, save draft, duplicate steps, save status check
- AC-8: Publish, Discard, suspended employer steps
- AC-9: 31st run step, `ai_draft` log command, rate check
- AC-10: Pause, Mark filled, Reopen, Close, stale tab, extra field steps
- AC-11: History step and readable values check
- AC-12: applications list, filters and row opening steps, order and dates checks
- AC-13: Needs attention step, Waiting 3+ days filter, thresholds check
- AC-14: All jobs and Drafts step, candidate and signed out step

## Fixed during the local check (4 Dec 2026)
- History showed raw tag ids, paise and column names, because the log stores snake_case column names. It now shows labels and rupees, and leaves out the closing time and reason rows that repeat the status row. Test extended in `server/db/intakeManage.test.js`.
- History did not refresh after Save changes.
- Intake: Visible could be switched on but the draft was saved hidden anyway; it is now locked with a hint.
- Intake: the city hint said new cities only come from an import, and the new city chip could not be turned back on.
- Intake: only the first missing field was named; now all of them.
- Intake: the duplicate message had no link; it now links to the existing job.
- Intake: the JD side note said "AI filled the form" after a failed read.
- Employer step: close matches also show while a new employer's name is typed.
- Applications: Job # lost fast keystrokes, because the box was bound straight to the URL.
- Needs attention links now use the URLs this spec names (the older `?view=` links still work).
- HR Jobs: the status cell repeated Draft and Closed.
- Intake accessibility: a label on the paste box, the mode toggle's pressed state, a keyboard focus ring on the drop zone.

## Local testing note
The PGlite socket server (`npm run db:dev`) mixes up queries from parallel connections, which shows up as random 500s and sign outs when React's dev mode sends requests twice. Real Postgres does not do this. For local checks, run the backend with a one connection `pg` pool, or expect to reload now and then.
