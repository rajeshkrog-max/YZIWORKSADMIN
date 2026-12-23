# Epic: Hardening (what is already built)

Part of the [YZI Works scope](index.md). This epic has one goal: make everything that is already built (marketing pages, the Early Builder, Early Partner and contact forms, Meet Ai Sera) work every time, and keep it that way. Build approach, workflow and the legend are in `index.md`; the At a glance table there covers this file too.

**Host history.** Feature 1 was designed for YZIServer (shared cPanel: jailed shell, per login process spaces, HTTP 406 on PDF and Word bodies, cron as the only keepalive). The backend moved to the Bluehost VPS (YZIVPS, systemd) on 2026-10-24, and again to the BigRock NVMe VPS (`ssh YZINEW`) on 2026-11-22. Feature 12 proves the BigRock move with evidence. Rows below that still name YZIServer describe the state when they were written.

## Already built (enrolled for context)

### A. Marketing site · existing
Home, About and Application Process pages with the theme toggle and announcement bar. code in `src/pages/`, `src/components/`

### B. Application and contact forms · in-progress
Early Builder, Early Partner and contact forms. They work live as of 2026-10-08 (upload, application email and contact email all proven), but the fix is uncommitted and no browser test guards it. code in `src/components/EarlyBuildersForm.jsx`, `src/components/EarlyPartnersForm.jsx`, `src/utils/r2Upload.js`, `server/formEndpoints.js`, `server/applicationUploads.js`

### C. Meet Sera login and student codes · in-progress
Google sign in, student codes, demo access and WhatsApp login. The server cannot verify the WhatsApp token yet because `MSG91_AUTH_KEY` is missing (feature 9). code in `src/components/sera/login/`, `netlify/lib/seraLogin/`, `server/index.js`

### D. Meet Sera résumé check and offers · existing
PDF upload, the one OpenAI call that checks it is a résumé, and the three offers built from it. code in `src/components/sera/SeraUpload.jsx`, `netlify/lib/seraOffers/`

### E. Meet Sera payment · in-progress
Razorpay order, verify and webhook for the ₹249 New User price. Covered by unit and fake service tests, never run end to end with a real payment. code in `src/components/sera/pay/`, `server/index.js`

### F. Meet Sera live interview (Vapi squad) · in-progress
One squad call: Sera, Vinit, Sonia, with the offer handoff and round timers. Proven against fakes, not against a real call in this pass. code in `netlify/lib/seraVapi/`, `src/components/sera/interview/`

### G. Meet Sera report and PDF · in-progress
One report and PDF per interview, generated once in the Vapi webhook. code in `netlify/lib/seraReport/`, `src/components/sera/report/`

### H. Backend service on YZIServer · in-progress
`server/index.js`, a plain Node server with a file store. It works, but it has gone down and been restarted by cron about 200 times (feature 1). code in `server/`

### I. Deploy and sync checks · in-progress
`scripts/deploy-sera-vapi.sh`, `scripts/smoke-live.mjs` and `server/frontendContract.test.js` keep the backend, the frontend and the live site in step. Built on 2026-10-08, uncommitted. code in `scripts/`, `server/`

## Foundations

### 1. Reliable backend runtime
Settle what YZIServer really is, then make an outage last seconds, not up to 19 minutes, with nobody logged in. (basis: processes should be disposable and restart fast)
**Done when:** the server is killed on purpose and answers again within about a minute with no ssh session open; a deploy never needs a manual restart; the finding about the host is written into `AGENTS.md`.
spec [0001](../specs/0001-reliable-backend-runtime/index.md)
code in `server/supervise.mjs`, `server/ensure.sh`, `server/start.sh`, `server/shutdown.js`, `server/recovery.js` (new); small edits in `server/index.js`, `server/store.js`, `netlify/lib/seraVapi/`, `scripts/deploy-sera-vapi.sh`
- [x] Design it (spec): `/architect reliable backend runtime`
- [ ] Build it: `/develop reliable backend runtime`
  - [ ] Prove the host facts: cron every minute, newest Node that runs on glibc 2.17, the cPanel checks (AC-1, AC-2, AC-12)
  - [ ] Watchdog and one minute cron live, old cron lines removed, kill drills pass (AC-1 to AC-6, AC-13, AC-14)
  - [x] Deploy script and Node version switched (AC-7, AC-12)
  - [x] Restart safe server: graceful stop, saved timers, catch up from Vapi, stuck reports, orphan slots (AC-8 to AC-11)
  - [ ] Proven live with a restart in the middle of a test interview, host finding written into `AGENTS.md` (AC-7 to AC-11)
- [ ] Verify it: `/check verify reliable backend runtime`
- [x] Test it: `/test reliable backend runtime`
- [ ] Review it (fresh model): `/check review reliable backend runtime`
- [ ] Document it: `/document reliable backend runtime`

### 2. Source control and push time checks · needs a decision
Get the hardening work committed and pushed, and run the tests, lint, build and the frontend and backend contract check on every push.
**Done when:** the branch is merged with history intact; a failing test or a frontend call the backend does not serve blocks the merge; the deploy no longer reports `+local`.
- [ ] Design it (spec): `/architect source control and push time checks`

### 3. Uptime monitor and alert · needs a decision
Check the live API and the site every few minutes from outside, and tell you when either fails.
**Done when:** stopping the backend on purpose produces an alert to you within minutes, and recovery produces a second message.
- [ ] Design it (spec): `/architect uptime monitor and alert`

### 4. Error log and failure alerts · needs a decision
Server errors, failed emails and failed R2, OpenAI or Vapi calls land in one place you can read, and the serious ones alert you. (basis: alert on what users feel, not on every error)
**Done when:** a forced email failure and a forced upload failure each appear in the log with the route and time, and the serious one reaches you; no secret or résumé text appears in the log.
- [ ] Design it (spec): `/architect error log and failure alerts`

### 5. Backups of server data · needs a decision
Sessions, orders and student codes copied off the server on a schedule, with a restore you have actually tried. (basis: three copies, one offsite, test the restore)
**Done when:** a backup runs without you, a copy exists off the server, and one restore into a clean folder has been proven to boot the server. Since 23 Nov this also covers the marketplace data (feature 13) and is part of the plan's launch checklist (feature 12).
- [ ] Design it (spec): `/architect backups of server data`

## Slice 1: Prove the live flows

### 6. Real browser check of the application forms · needs a decision
A scripted run in a real browser on the live domain submits the Early Builder, Early Partner and contact forms, including a PDF upload, and confirms the team email arrived.
**Done when:** one command prints pass or fail for each form; a PDF and a Word file upload through the real firewall; the test emails are clearly marked so the team can ignore them.
- [ ] Design it (spec): `/architect real browser check of the application forms`

### 7. Real call end to end test · needs a decision
One scripted run of login, résumé, offers, the live call, report and PDF against the real system, so the paid flow is proven and not only simulated.
**Done when:** a run ends with a stored report and a downloadable PDF, reports how many real minutes and rupees it used, and cannot run twice by accident. This is the 23 Nov plan's Phase 1 item 8 (Sera Interview and PDF verified end to end), so it is due before 1 Dec.
- [ ] Design it (spec): `/architect real call end to end test`

## Slice 2: Money and login

### 8. Payment safety · needs a decision
A real test payment goes through create, verify and the webhook once, and a double click or a retry never charges twice or loses a paid order. (basis: verify the signature, make the webhook idempotent)
**Done when:** a test payment creates one order and one interview; a failed payment is recorded as failed; a repeated verify or webhook changes nothing; a paid but unused order can still start a call; each case is a test. This is the 23 Nov plan's Phase 1 item 9; showing these outcomes to admins is feature 27.
- [ ] Design it (spec): `/architect payment safety`

### 9. WhatsApp login verification
Check the WhatsApp login token on the server with the MSG91 auth key, and surface a missing key in diagnostics instead of silently trusting the browser.
**Done when:** a forged token is refused, a real one signs in, and `/api/sera/diagnostics` shows whether the key is set.
- [ ] Build it: `/develop whatsapp login verification`

## Slice 3: Clean up

### 10. Retire legacy code and rotate secrets · Beta
Remove the Retell, Gemini and Netlify leftovers from the repo and the server, delete the old test scripts and archives on the server, rotate every key that appeared in chat or committed scripts, and keep only real student codes.
**Done when:** a search finds no Retell, Gemini or `sera-*` Netlify function code or settings; the old keys no longer work; the server home folder holds only what runs; the placeholder student codes are confirmed real or removed with you.
- [ ] Build it: `/develop retire legacy code and rotate secrets`

### 11. New favicon and app icons · Alpha
Replace the current favicon with the new YZIWorks icon set from `C:\Users\vaibh\Downloads\favicon.zip` (SVG, 96px PNG, ICO, Apple touch icon, two web app icons and a web manifest), and point the site `<head>` at them.
**Done when:** the files from the zip are served from the site root, `index.html` links the icon, shortcut icon, Apple touch icon, manifest and the `YZIWorks` app title, the old icon is gone, and the live site shows the new icon in a browser tab and on a phone home screen.
- [x] Build it: `/develop new favicon and app icons` (deployed to yziworks.com 2026-10-08, build ec3f77e+local-20261008-2223)
- [ ] Verify it: `/check verify new favicon and app icons`

## Launch readiness (23 Nov plan, before 1 Dec)

### 12. BigRock migration verification · in-progress
The 23 Nov plan asks for evidence, not just "the domain loads", that the move to the BigRock VPS (`ssh YZINEW`) is complete, plus recovery notes a second person can follow. Rows 5 (backups and restore), 7 (Sera Interview and PDF end to end) and 8 (payments and webhooks) cover their parts of the same checklist.
**Done when:** a dated evidence file shows DNS, routing and SSL for both domains, backend and frontend health, a restart drill, data present and intact after the move, login and permissions, Razorpay webhook reaching the new host, email and WhatsApp delivery; `AGENTS.md` and `server/AGENTS.md` name the BigRock host; a recovery runbook names a second authorised technical owner (recorded `OPEN` by decision on 27 Nov; secret rotation `NOT DONE` by decision).
spec [0004](../specs/0004-bigrock-migration-verification/index.md) · code in `scripts/verify-host.mjs`, `scripts/verify-host/`, `docs/evidence/`, `docs/runbook/`, plus the Razorpay webhook in `netlify/lib/seraPayment/` and `server/index.js`
- [x] Design it (spec): `/architect bigrock migration verification`
- [ ] Build it: `/develop bigrock migration verification`
  - [ ] Evidence script core, redaction, and the frozen data baseline against YZIVPS while it still exists (AC-1, AC-7, AC-14)
  - [ ] Outside and inside checks: DNS, SSL, real visitor IP, health, separation and permissions, the `JWT_SECRET` fix (AC-2 to AC-5, AC-8)
  - [ ] Razorpay webhook built, deployed and proven with one real payment, one failed attempt and a refund (AC-10)
  - [ ] Runbook with offsite key copy, reverse DNS, then the guarded kill and reboot drill (AC-6, AC-11, AC-12)
  - [ ] Manual proofs, rollup, PDF, sign off, then docs refreshed and YZIVPS cancelled (AC-9, AC-11, AC-13 to AC-15)
- [ ] Verify it: `/check verify bigrock migration verification`
- [ ] Test it: `/test bigrock migration verification`
- [ ] Review it (fresh model): `/check review bigrock migration verification`
- [ ] Document it: `/document bigrock migration verification`

## Data quality

### 41. Field validation on every form · in-progress
Every form field accepts only what it should (names are letters, phones are real Indian mobiles, a skill is never a phone number), checked in the browser and again on the server, with a read only owner report of old records that break a rule. Triggered on 2026-12-23 by a phone number approved as a skill.
**Done when:** every field in spec 0020's inventory follows its rule in the browser and on the server, the Early forms, contact form and Sera login still work end to end, `/hr/data-check` lists old failing records, and the log only switch has been emptied after its first week.
spec [0020](../specs/0020-field-validation-standard/index.md) · code in `netlify/lib/fields/`, `src/components/forms/`, every form page, `netlify/functions/`, `server/`
- [x] Design it (spec): `/architect field validation on every form`
- [x] Build it: `/develop field validation on every form`
  - [x] Zod, the shared field kinds, contact detector, `parseForm` and the browser form hook (AC-1 to AC-12)
  - [x] Profile, sign in, skills, HR, business and import forms on browser and server, AI draft flags (AC-1, AC-4 to AC-13)
  - [x] Early forms, contact form and Sera login with the pre OTP check and the log only switch (AC-15, AC-16)
  - [x] Owner report page, lint rule and route contract test, then one deploy (AC-1, AC-14) (deployed live 23 Dec, build 4d38d82, log only switch on for sera, early, contact)
- [ ] Verify it: `/check verify field validation on every form`
- [x] Test it: `/test field validation on every form` (tests beside the code in `netlify/lib/fields/` and `server/`: kinds, forms, parseForm, contact, field rules, guards, typing filters, data check, lint rule)
- [x] Review it (fresh model): `/check review field validation on every form` (23 Dec, Sonnet: 4 majors, 2 fixed in code, 2 settled by the pre deploy checks; see docs/reviews/2026-12-23-feat-sera-vapi-squad.md)
- [x] Document it: `/document field validation on every form` (release note docs/releases/2026-12-23-field-validation.md)

## Deferred
Out of scope for the current build pass, kept so the plan stays honest.
- **Personal data retention and deletion**: delete old résumés and transcripts on a schedule and remove one person's data on request · needs a decision · GA
- **Tested rebuild on a fresh VPS**: the recovery runbook from feature 12 lists the config inventory, but nobody has rebuilt the platform from it · needs a decision · from spec 0004
- **Move to another host**: only if feature 1 finds this host cannot be made reliable · needs a decision (overtaken: moved to YZIVPS on 24 Oct and to BigRock on 22 Nov)
- **Spend caps and cost alerts**: a monthly limit and an alert for OpenAI and Vapi spend · needs a decision
- **Admin view of interviews and student codes**: see sessions, seats and failures without opening files on the server · needs a decision (the marketplace admin, features 26 and 27, may absorb part of this)

## References

**Project sources**
- `AGENTS.md` and `server/AGENTS.md`: the stack, the deploy flow and the host facts this scope starts from.
- Live findings from 2026-10-08: about 200 automatic restarts in `~/yzi-backend/yzi-backend.log`, per session process spaces on YZIServer, HTTP 406 on PDF and Word upload bodies, and the form endpoints that returned 404 before the port.
- `docs/sera-vapi.md`: the call flow that feature 7 must exercise.

**Practices and standards**
- Tracer bullets: build one thin real path end to end first. Foundations before features. Alert on what users feel. Keep three copies of data, one offsite, and test the restore. Verify payment signatures on the server and make webhooks safe to repeat.

**Links** (web verified, except where noted)
- [The Twelve-Factor App, Logs](https://12factor.net/logs): treat logs as an event stream written to standard output.
- [The Twelve-Factor App, Disposability](https://12factor.net/disposability): fast start, graceful stop, and robust to sudden death.
- [Google SRE book, Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/): alert on user visible symptoms, and the four golden signals.
- [CISA, Back Up Business Data](https://www.cisa.gov/audiences/small-and-medium-businesses/secure-your-business/back-up-business-data): the 3, 2, 1 rule and scheduled recovery tests.
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html): revoke an exposed key first, then replace it.
- [Razorpay, build the standard web integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/build-integration/): verify the payment signature on the server.
- [Razorpay, validate webhook signature](https://razorpay.com/docs/webhooks/validate-test/): check the signature on the raw body, and expect duplicate deliveries.
- [Vapi, server URL events](https://docs.vapi.ai/server-url/events): status updates and the end of call report that feature 7 reads.
- [Tracer bullets and prototypes (Artima)](https://www.artima.com/articles/tracer-bullets-and-prototypes): tracer code is a thin end to end skeleton, not a throwaway.
- [MSG91 OTP widget](https://docs.msg91.com/otp-widget) (partly verified): confirms a "Verify Access Token" step after the widget issues its token. The exact server endpoint was not confirmed on the official page, so feature 9 should check the MSG91 docs before building.
