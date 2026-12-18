# Verify: candidate side · spec 0008 · updated 2026-12-04
_Steps derived from spec 0008 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._
_Local run on 30 Nov 2026 (PGlite dev database, `npm run dev`, Chrome): steps marked (local ✓) passed there; the live run is still owed._
_4 Dec 2026, `/check verify` on a fresh local database (all migrations applied from scratch, fake R2): steps ticked `[x]` ran and passed locally in that run (Chrome plus API calls). Ticks are local only; the live run after deploy is still owed for every step._

## UI / manual
- [x] Signed out, every page (Home, About, Find Work, a job): nav shows Find Work, Meet Ai Sera, About Us, Sign in; signed in: My Work and the avatar menu (My profile, HR workspace for HR, Sign out); phone menu shows the same → AC-1 (4 Dec: the main site Navbar failed this first (no avatar menu, no Sign out, "HR" as a top link, another order), and the About page had no bar at all. Both fixed the same day (shared `AccountMenu`, the spec's order, the bar added to About on the owner's OK). Rechecked on Home, About, Find Work, My Work and a job: signed out, signed in as a candidate and as HR, Sign out in place, and at 390 px. Meet Ai Sera keeps its own frame, as AC-1 allows for the Sera screens.)
- [x] Sign in from /signin with no `next` → lands on /my-work; with `next=/jobs/…` → back on that job → AC-2
- [x] Find Work: pick a city, a kind of work, a skill and a minimum pay → only matching jobs; copy the address into a private window → the same filters and results → AC-3 (local ✓ city)
- [x] Guest searches a masked job's real company name → no result, and no response in DevTools contains the name; a verified Google account finds it; a WhatsApp only (typed email) account does not → AC-4
- [x] Minimum pay 500 a day shows only jobs paying at least ₹500 a day; pay with no unit in the address is dropped and the page reloads → AC-5
- [x] /jobs?city=atlantis → the page drops the bad filter and shows all jobs; Clear filters empties them; nothing matching shows "Nothing matches yet" → AC-6
- [x] New candidate taps Apply → /profile?next=… lists what is missing; save without the consent tick → asked to tick; a 2012 birth date → under 18 message, nothing saved; a valid save returns to the job; Apply asks only for a note → "You've applied" → AC-7, AC-10, AC-11, AC-13 (local ✓)
- [x] Someone who applied before (spec 0007 quick form) applies again → sent to /profile with known fields filled and the new consent tick shown → AC-7, AC-13
- [x] /profile Privacy: turn "use my profile" off → confirm; Jobs for you shows "Matching is turned off"; Apply sends to /profile; HR card shows no profile and no résumé; turn it on again → all back → AC-8, AC-19
- [x] Owner approves the Terms "Your profile" section and the two consent texts (record who and when here) → AC-9 (approved by the owner in chat on 5 Dec 2026, before the deploy)
- [x] Résumé: upload a PDF → shows size and date; upload a renamed .png → "not a PDF"; a 6 MB PDF → "over 5 MB"; Replace and Remove work; View downloads it → AC-12
- [x] My Work: profile card (Ready or missing list), Sera block, Jobs for you (two candidates with different preferences see different jobs, each with a "Matches: …" line), My applications with status labels; works on a phone → AC-14, AC-15, AC-17 (local ✓ desktop)
- [x] Find Work "Matches for me" (signed in, ready profile) → only matches, with reasons; a guest sees "Sign in to see your matches" → AC-16
- [x] HR job page: applicant card shows city, headline, wanted work, skills, availability, pay, note and Résumé; Move to Shortlisted → badge changes; candidate's My Work shows Shortlisted; Selected and Not selected ask to confirm; Not selected asks for an optional reason → AC-18, AC-19 (local ✓ shortlist)

## Commands
- [x] `npm test` → 0 failed (includes server/db/candidateSide.test.js, netlify/lib/marketplace/candidateSide.test.js) → AC-3 to AC-19 (local ✓: 447 pass)
- [x] On the server after deploy: migration `20261130120000_candidate_side` applied; `public_jobs` has `city_slug`, `skill_slugs`, `skill_tag_ids` → AC-3, AC-14 (5 Dec, live build 0c9c911, passed)
- [x] `curl -s 'https://yziworks.com/api/marketplace/jobs?pay=500'` → 400 `{"error":"invalid","field":"unit"}`; `?for=me` without a cookie → 401 → AC-5, AC-16 (5 Dec, live build 0c9c911, passed)
- [x] `curl -s -X PUT https://yziworks.com/api/marketplace/me/profile -H 'Origin: https://yziworks.com' -H 'X-YZI-Client: web'` → 401 sign_in_required → security model (5 Dec, live build 0c9c911, passed)
- [x] Two HR tabs move the same applicant → the second gets "changed just now" (409) → AC-18

## Value sourcing checks
- [x] Consent version: after a save, the active `profile_processing` row has `policy_version` 2026-11-30 and the older 2026-11-29 row is withdrawn → `PROFILE_CONSENT_VERSION`
- [x] Age: a birth date exactly 18 years ago today (India time) saves; one day younger refuses → age rule source
- [x] Pay filter compares the same unit only: a ₹20,000 a month job does not match 500 a day → pay source
- [x] Match place: a Remote only profile sees only Remote or Any jobs; an Any profile sees other cities too → match rule source
- [x] My Work date for an application equals its applied time → `candidate_applied_at`
- [x] Résumé download name is `Resume-<first name>.pdf` and the HR download writes one `viewed` row with field `resume` → résumé sources

## Acceptance-criteria coverage
- AC-1, AC-2 nav steps · AC-3 to AC-6 filter steps and curl · AC-7, AC-8, AC-9 consent and Terms steps · AC-10 to AC-13 profile and apply steps · AC-12 résumé · AC-14 to AC-17 matches and My Work · AC-18, AC-19 HR card
