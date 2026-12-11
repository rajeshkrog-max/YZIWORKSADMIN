# 0012. The rest of the marketplace

**Date**: 2026-12-11
**Status**: Built and tested locally (534 tests, lint, build pass); not committed, not deployed. Every call below was made by Claude on 11 Dec ("build everything first, I'll see at last") and is waiting for the owner's review.

Builds scope features 20 and 28 to 38 on the records already designed in [spec 0006](../0006-marketplace-data-model/index.md). Nothing here changes the Sera Interview.

## Calls to review

Change any line and the code follows; none of them is hard to undo except where it says so.

### Candidate quick assessment (28, 29)
1. Five fixed written questions, about two minutes. Each answer 10 to 600 characters.
2. One AI call per attempt gives a score from 0 to 100 and three short tips. Same OpenAI client as the JD reader.
3. Limit: **3 scored attempts in 30 days**. A failed AI call does not use one up.
4. Cost guard: at most 6 starts per person per day, and 200 scorings a day for the whole site.
5. Needs the profile consent first. Candidates see their own history. Admins see scores, and opening someone's answers is logged. Employers see the score only.

### Employers (30 to 33)
6. Signing a business up needs **Google sign in** (a typed email is not proof enough for someone who will see candidates).
7. One business per person for now. A new business waits for an admin to approve, reject or suspend it.
8. Signing up never links to a company record HR already made, even with the same name, so nobody can claim another company's jobs.
9. An employer's requirement arrives as **submitted**. It is never public until HR accepts it and publishes it.
10. "Show our company name" sets the default of the job's Masked switch.
11. Talent browsing shows only candidates who switched on sharing, and only skills, experience, city, availability and assessment score. No names or contact details. The employer asks for an introduction against one of its requirements; YZI handles contact.
12. The employer assessment (32) is five questions about hiring readiness, same limits.

### Matching and fulfilment (34 to 37)
13. Candidates set availability in one tap on My Work. After 30 days without a change they are asked if it is still right.
14. Matching is rules, not AI: kind of work, city or remote, shared skills, availability, assessment score. Each suggestion shows its reasons. A person always decides. Admins and owners only (page `/hr/matching`). People who are not available or in the wrong place are dropped. Intro requests from businesses and shortlist suggestions land as rows without an application date and are listed under Introductions.
15. HR cannot send an applicant to a business or mark them Selected; only admins and owners can (menu on the applicant card). An engagement starts from a **selected** application and moves assigned, accepted, in progress, completed (or cancelled with a reason). Payment status is recorded by hand: not due, due, paid, waived, disputed.
16. Candidates and employers see their own engagement's status and dates, never payment status or notes.
17. Admin notes can be added but never edited or deleted (the database refuses it). Engagements, payment status, notes, matching and usage pages are admin and owner only (`/hr/engagements`, `/hr/matching`, `/hr/usage`).

### Search engines and numbers (20, 38)
18. Each job page gets its own title, description and Google JobPosting data, and there is a sitemap at `/api/marketplace/sitemap.xml`. Masked companies stay masked in all of it. `public/robots.txt` is new: it keeps /hr, /my-work, /profile, /signin, /assessment and /business/ out of search results. Link previews in WhatsApp and similar apps are not included (that needs a web server change).
19. Usage numbers are counted from our own database: sign ups, profiles, applications, requirements, assessments, per day. No tracking script. Visits are already visible in Cloudflare.

## Also added
- A **For Businesses** link in the top menu and the account menu, and a **Business** area: sign up, pending notice, dashboard, `/business/requirements/new`, `/business/talent`, `/business/assessment`.
- HR tabs: Businesses (approve, reject, suspend), Matching, Placements, Payments, Usage (last four admin and owner only). Jobs gain a "From businesses" view and an "Accept as a draft / Reject with reason" bar.
- Two additive migrations: `20261211000000_assessments` and `20261211000100_fulfilment`. The deploy applies them; they cannot be rolled back.

## Alerts and the talent switch (added 11 Dec evening)
- **Browser alerts** (`/hr/alerts`, admins and owners): a notification on the phone or computer for a new business waiting, a new hiring requirement, and the existing "report failed twice" alert. Uses Web Push with the `web-push` package; keys are `VAPID_*` in the server `.env`; devices are kept in `server/data/push-subscriptions.json` (not the marketplace database, so an alert about a broken database still goes out). It cannot warn when the server itself is down; that needs an outside uptime service.
- **Find people is switched off** (`MARKETPLACE_TALENT_BROWSE` empty). The share consent says "employers it matches me with", which does not say businesses can browse. Open it only after new wording is approved and people agree again (new consent version).

## Not built
- Spec 0011 (PIN codes): the official files need a data.gov.in login and the Local Government Directory download has a captcha, so I could not fetch them. Put the two files in a folder outside the repo and it can be built.
- Erasing a person's data (spec 0006 erase text): no erasure flow exists in the code yet.

## Needs the owner, so not built

| Item | What is needed |
|---|---|
| Wording shown for assessment and employer sharing consent | Approve or rewrite the draft text before launch |
| Locations by PIN code (spec 0011) | Download the two government files yourself (login and captcha) into a folder outside the repo |
| Uptime alert for a server that is fully down (3, 4) | An outside uptime service (a server cannot push when it is off) |
| Real interview call test (7) | A person with a microphone; it costs real money |
| Real payment test (8) and the Razorpay webhook | The owner's Razorpay account |
| Rotating old secrets (10) | Logins at each provider |
| Checks on every push (2) | The repository question first (it is public) |
