# 0014. Business workspace, from the 22 Dec pending issues list

**Date**: 2026-12-22
**Status**: Built and tested locally; committed but not deployed (batch 2). Every call below was made by Claude on 22 Dec ("see what all is built and then further improve it") and is waiting for the owner's review. Batch 1 of the same list (copy, renames, My Requirements, business sign up without Google) was deployed as `eba93d1`.

Builds on [spec 0012](../0012-remaining-marketplace-features/index.md) (employers) and [spec 0013](../0013-signin-business-skills-fixes.md). Nothing here changes the Sera Interview, its rounds, its timings or its cost control.

## Calls to review

### Business hiring readiness check (employer-v2)
1. The business check is now **11 multiple choice questions plus 1 written answer** (was 5 written). The candidate check is unchanged (5 written, candidate-v1).
2. The 11 choices are scored by rule in code, 0 to 3 points an option. The written answer is scored by the same single AI call as before, but the AI now reads that one answer only, so a business attempt costs less than a candidate one.
3. Final score = 80% choices + 20% written answer. Up to two tips come from the weakest choices (each question carries a fixed tip), then one tip from the AI on the written answer.
4. The browser never receives the points or tips. A stored attempt keeps the text of the option picked, so it reads on its own. Old v1 attempts keep their own stored questions and still display.
5. The question wording is a **draft written by Claude**: the owner should read and approve or rewrite it (`netlify/lib/marketplace/assessment.js`, `EMPLOYER_ITEMS`). Same limits as before (3 scored attempts in 30 days, daily caps).

### JD upload on the business requirement form
6. A signed in, **approved** business can upload a JD (or paste text) on "Send a requirement". AI fills the form; **nothing is sent until the person presses Send** and our team still reads every requirement before it is published.
7. It reuses the recruitment reader (spec 0009), with tighter limits: 8 reads an hour per person, 20 requests an hour per person, 2 at once on the server, 300 a day for the whole site. It is never available to guests. The company name the AI finds is dropped, and no other company is matched.
8. The JD file is stored like an HR one (`jd` file kind). Only recruitment staff can download it.

### Business team
9. The owner of a business adds colleagues by email (up to 10 people). They sign in at `/signin` with Google using that exact email and share the business. Members can read the team; only the owner adds or removes. The owner cannot be removed. One business per person.
10. **Security rule added in `viewer.js`:** an invited member (role member) only counts once their email is proved by Google. The owner who signed the business up keeps working without Google. This stops a typed email from claiming an invited address.

### Overrides to earlier specs
11. Spec 0013 **AC-6** (a person with a profile keeps worker menus even with a business) is overridden since batch 1: any account with a business and no recruitment role never sees Dashboard or My profile.

## Not built, and why
| Item | Why |
|---|---|
| Buy and assign SERA interviews from the business workspace; employer-only report; recruitment triggering an offer to a business | Touches the one interview per email, report generation and payment rules in AGENTS.md. Needs the owner's explicit confirmation of those rule changes first. |
| Business alerts (notify a business when its requirement moves) | Web Push exists for admins only and needs `VAPID_*` set on the server. Needs a decision on push or email and the list of events. |
| Business CSV or Excel import of requirements | Recruitment import exists (spec 0009); a business version needs its own limits and review step. |
| "Practice" in the PDF report disclaimer, "HR round" | Protected interview and report configuration. |

## Tests
`netlify/lib/marketplace/assessment.test.js` (scoring), `server/marketplace/employerIntake.test.js`, `server/marketplace/businessTeam.test.js`, and updated `business.test.js` and `assessment.test.js`.
