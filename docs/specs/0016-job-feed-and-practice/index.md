# 0016 Job feed ("Around the web") and Practice

Status: built locally on 22 Dec 2026, **not deployed**. The owner decided the Practice rules in chat on 22 Dec 2026 (see "Decisions"). Two things need the owner before it goes live: one real test call (Sera's closing line), and the terms points under "Sources".

## What it is

1. **Job feed.** The Work page (`/work`) has two tabs: *On YZI Works* (our businesses, unchanged) and *Around the web* (`/work?feed=web`): jobs read every hour or so from Remotive, Arbeitnow, Freelancer.com and EMT HR Solutions (careers.oneemt.in). Search, filters, page by page navigation, a detail drawer, a link back to the board.
2. **Practice.** A button in the job drawer opens a paid Sera interview about that one job. The job replaces the three offers: no offer cards, no recommendations, and the report says how the person fits the job.

It lives on the public `/work` page, not behind sign in: Remotive's terms forbid using its jobs to collect sign ups, so listings must be fully visible to guests.

## Decisions (owner, 22 Dec 2026)

- Practice is **paid each time, per job**: its own ₹249 payment, one per (email, job). It does not use up, and is not blocked by, the normal interview.
- Remotive is included, with Practice. EMT is included (the owner says YZI is their partner). Freelancer is built and **on**.
- Rounds, timings and the once only webhook report are **unchanged**.

## Data

`feed_jobs` and `feed_sources` (migration `20261222000000_feed_jobs`, additive). Separate from `opportunities`: no applications, never in the sitemap or job posting data, plain text descriptions cut at 6000 characters, links must be https and on the board's own host (a CHECK and `safeUrl`). `pg_trgm` exists in production (checked on 22 Dec 2026).

## Sync (`server/db/feedSync.js`)

In process, started from `server/index.js` when `MARKETPLACE_DATABASE_URL` is set. Off with `FEED_SYNC=off`; the test servers do not start it (`SERA_SKIP_DOTENV`) unless `FEED_SYNC=on`. The time of each attempt is stored before the board is asked, so a restart or deploy never asks early.

| Board | Gap | Whole list? | Kept |
|---|---|---|---|
| Remotive | 6 h (their limit is 4 reads a day) | yes | gone after 2 syncs without it |
| Arbeitnow | 1 h, up to 3 pages | no | 45 days old at most; off after 21 days unseen |
| EMT | 1 h | yes | gone after 2 syncs without it |
| Freelancer | 1 h, 2 pages of 100 | no | 14 days old at most; off after 3 days unseen |

A failing board doubles its gap (up to 16 times). An empty or all rejected answer counts as a failed read, never "every job is gone". Inactive rows are deleted after 60 days.

## API (`server/marketplace/feedRoutes.js`)

Public, rate limited, `X-Robots-Tag: noindex`: `GET /api/marketplace/feed-jobs` (filters `q`, `source`, `category`, `type`, `workplace`, `country`, `posted`; `limit` 10, 20 or 50; cursor paging, `total` on the first page only), `GET .../feed-jobs/facets` (5 minute cache), `GET .../feed-jobs/:id`. Admin only: `GET /api/marketplace/hr/feeds` (when each board was last read). Each job carries `practice: true|false`.

## Practice, how it works

- **Sign in.** `/meet-sera?practice=<job id>` opens the New User sign in for that job (no student tab, no demo). `POST /api/sera/login` takes `practiceJobId`; the server reads the job once and copies it onto the session (`session.practice`). After that no step needs the marketplace database. The browser never receives the listing text.
- **Own slot.** Reservation key `email#practice:<job id>` (`netlify/lib/seraPractice/job.js`), same folder and shape, so recovery works unchanged. Orders carry `practiceJobId`; `unusedPayment` and `ordersToReconcile` only match the same kind, so a practice payment is never credit for the normal interview and the other way round. A forgiven early stall frees only the practice slot. Signing in by WhatsApp number never reopens a practice.
- **One offer.** `POST /api/sera/extract-resume` still reads the résumé (one call), then one job context call (a second only if the answer is unusable, then an error, no canned offer) builds the single offer: the listing's own company and role, no pay range, 3 requirements, one fit line and one final round situation. The listing text goes to the model as data and **never** into any message the interviewers read.
- **Call.** Same squad call, same rounds, same timers. When Sera's round starts the server sends her one system note (once, practice only): this is a practice for the real job, do not mention offers, call `show_offers` as a signal only. The page then picks the single job by itself (no cards) and the existing handoff to Vinit follows, now saying "real job listing ... Use only this job".
- **Report.** Built once, in the webhook. For a practice the prompt says it is a real listing (its company may be named) and the offer fit is checked against the listing's 3 requirements; the report and PDF say "Job fit".
- **Per board switch.** `FEED_PRACTICE_OFF=arbeitnow,freelancer` (comma list) turns Practice off for boards without a deploy.

## Sources, terms and what to check

- **Remotive** (API terms in its own response): link back and credit (done); jobs are delayed 24 hours; at most 4 reads a day (6 h gap); do not submit to Google Jobs (kept out of SEO and the sitemap); no sign up gating (public). It returns about 13 jobs.
- **Arbeitnow** (free API): link back required (done). Their page says commercial use needs a conversation and a monthly fee. Practice is paid, so **the owner should write to them**, or turn it off with `FEED_PRACTICE_OFF=arbeitnow`. Mostly DACH jobs, few suit Indian users.
- **EMT** (careers.oneemt.in): no public API; the page's own script reads `oms.oneemt.in/index.php?action=get_jobs`, which is what the sync reads. The owner says YZI is their partner: **get it in writing**, ideally with an official feed. Their apply endpoint is never called; every EMT job links to their careers page with the job code in the text.
- **Freelancer.com**: public `projects/active` endpoint, no sign in. "Work Sourcer" is an allowed integration type in their docs; no explicit scraping terms were found. Optional `FREELANCER_ACCESS_TOKEN` (header `freelancer-oauth-v1`) for a higher limit. Contact: api-support@freelancer.com.
- The sync's User-Agent is generic (`YZIWorksJobFeed/1.0`).

## Needs the owner before it goes live

1. **One real test call.** Sera's saved squad prompt says "the offers are on screen, call `show_offers`". The practice note (above) tells her otherwise, but only a real call shows whether she obeys. If she still says it, the squad prompt needs a line: *"If a system note says this is a practice for one real job, do not talk about offers; say you will now move on to the next round, call `show_offers` as a signal only, and stay silent."* This is a change to the Vapi squad, which the repo cannot make.
2. Decided 2026-12-22 by the owner: Practice is **on for every board** (no `FEED_PRACTICE_OFF`), and EMT permission exists (the owner has it; keep the written copy). Arbeitnow's commercial-use fee point stays open: it applies however the jobs are read, so the owner should still write to them. All four boards are read through free public endpoints, no key and no cost; HTML scraping was considered and not used (more fragile, and Remotive asks for its API).
3. ~~Price~~ Decided 2026-12-22: Practice stays at the same ₹249 (`SERA_VISITOR_PLAN`).

## Not built

- Signed in marketplace users sign in again for Practice (Sera has its own Google or typed email and WhatsApp OTP sign in). Reusing the marketplace session is a follow up.
- An admin "sync now" button and a feeds status screen (the API exists).
- Alerts for new feed jobs.
