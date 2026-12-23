# Verify: field validation on every form · spec 0020

Run against the local stack (`node .pglite/stack.mjs`: in memory database, fake R2 and OpenAI, no real keys) and `npx vite --port 5173`. Set `MARKETPLACE_EMAIL_CHECK=1` to turn the domain check on locally, and a dummy `RESEND_API_KEY` so the form routes get past their "sender missing" answer (only refused requests are sent). Last run: 23 Dec 2026.

## UI / manual

- [x] Profile: type `12abc.5` in Expected pay → the box shows `12.5` and "Please use whole rupees" → AC-2
- [x] Profile: type `9x0` in Hours per week → the box shows `90`, and leaving it shows "Please enter a number from 1 to 84" → AC-2, AC-10
- [x] Profile: add a digit to the name, then Save → focus moves to Full name, which has `aria-invalid` and `aria-describedby="fe-name"`; the error clears as soon as the name is valid → AC-3
- [x] Profile: an old stored name `Soft123` → a quiet note "Please update this to save it cleanly", not an error → AC-12
- [x] Contact form: `Shivam123` in Name, `Call me on 9876543210` in Subject → each message under its field when left; `+91 98765 43210` typed key by key becomes `9876543210` → AC-2, AC-3, AC-9, AC-15
- [x] `/signin`: WhatsApp `+91 98765 4321x` → the letter never gets in, and "Please enter a valid 10 digit mobile number" shows, with no code sent → AC-2, AC-15
- [x] Add from JD with a draft that holds skill `9011256256` and perks with a phone → the skill is a flagged chip with its reason, Fix and Remove; Save is refused while either is there, and focus goes to Perks → AC-13
- [x] Meet Sera older card (`/meet-sera?start=visitor&rejoincode=YZI-TEST`, signed out): name `Ravi123` and email `ravi@` → each error under its field, WhatsApp stays locked → AC-15
- [x] Meet Sera demo code: name `Ravi <b>` → "Please use letters only in your name"; code typed `yzi test-demo!` becomes `YZITEST-DEMO` → AC-2, AC-15
- [x] `/recruitment/data-check` as owner with a stored skill `9011256256` → one row (Skill, Name, rule, value, Open), and Open lands on Lists searched for it → AC-14
- [ ] Early Builders and Early Partners forms in the browser → not reachable: both were unlinked from the site on 22 Dec (commit eba93d1). Their server routes are checked below → AC-15

## Commands

- [x] `node <scratchpad>/verify0020.mjs <repo>` against the stack → 36 of 36 checks pass: names, skills, numbers, dates, contacts, emails, job rules, the report, check-application, verify-otp, send-contact and the Sera login routes → AC-1, AC-4 to AC-7, AC-9 to AC-12, AC-14, AC-15
- [x] Same script, `logonly` mode, stack started with `FIELD_RULES_LOG_ONLY=sera,early,contact` → bad fields pass; the log has `[field-rules] log only: early check-application field=firstName rule="..."` with no value → AC-16
- [x] HR job with a new employer website `acme.in` → stored as `https://acme.in`; `not a link` refused → AC-8
- [x] CSV import with one good and one bad row → 1 imported, row 3 listed as "description: Please remove the phone number; skills: A skill needs at least one letter" → AC-13
- [x] `npm test`, `npm run lint`, `npm run build` → green

## Acceptance criteria coverage

AC-1 ✅ · AC-2 ✅ · AC-3 ✅ · AC-4 ✅ · AC-5 ✅ · AC-6 ✅ · AC-7 ✅ · AC-8 ✅ · AC-9 ✅ · AC-10 ✅ · AC-11 ✅ · AC-12 ✅ · AC-13 ✅ · AC-14 ✅ · AC-15 ✅ except the Early forms in the browser (unlinked, blocked) · AC-16 ✅
