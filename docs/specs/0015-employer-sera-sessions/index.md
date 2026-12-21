# 0015. Employer assigned SERA sessions (DRAFT for owner approval)

**Date**: 2026-12-22
**Status**: Design only. No code. The owner confirmed on 22 Dec that this may be designed; the cost, payment and report rules in AGENTS.md change only after the owner approves the calls below. Source: the 22 Dec pending issues list (HR Workspace and Business login pages).

## What the list asks for
1. Recruitment staff can trigger a SERA session from a requirement. The business gets a notification to buy.
2. The business buys sessions and assigns them to its applicants.
3. The applicant's report goes to the employer in an **employer format** and is never visible to the applicant, even if they pay.
4. Taking an employer assigned session is the applicant's own decision (landing page copy, shipped 22 Dec).

## Rules in AGENTS.md this touches (the owner must approve each)
| Rule today | Proposed change |
|---|---|
| One interview per email, reserved before the Vapi call | Keep it for the personal (paid or student) interview. An assigned session is a **separate kind**: at most one per (applicant, requirement), and at most 3 open at once per applicant. It never uses up, or is blocked by, the personal interview. |
| Report and PDF generated once per interview, in the Vapi webhook only | Unchanged for the personal interview. An assigned session also gets **one** employer report in the same webhook, with the same retry cap (at most two runs). No new analysis call anywhere else. |
| Cost control (the person pays or has a student code) | The **business pays**, before any call is created. Credits are bought in packs, spent one per assigned session, and a credit is spent only after the Vapi call exists (same order as today). |
| Rounds, timings, squad prompts | **Unchanged.** The assigned session uses the same three rounds. Only the report differs. (A requirement specific interview would change squad prompts and needs its own approval.) |

## Calls proposed by Claude (change any line and the design follows)
1. **Who pays:** the business, through Razorpay, packs of 5, 10 and 25 sessions. Price per session is the owner's to set (placeholder: the personal price, ₹249). Refund policy: unused credits refundable on request by support.
2. **Who can trigger:** recruitment staff and admins, from the requirement, with a one line reason. It only creates a notification and a "SERA offered" status on the requirement. Staff cannot spend a business's credits or assign for them.
3. **Notification:** an in app banner on My Requirements plus an email to the business owner (MSG91 email, `internalEmail.js` pattern). Browser push is a later option and needs `VAPID_*` on the server.
4. **Assign:** the business picks applicants of that requirement and presses Assign. The applicant gets a WhatsApp or email link and an "Employer session" card on their Dashboard. It states who asked, why, that taking it is their choice, and what the employer will see.
5. **Consent:** a new consent purpose (`employer_session`), accepted before the call starts. Declining is fine: the business sees "declined", no penalty, and the credit returns. Needs new consent wording approved by the owner and a consent version bump.
6. **Employer report:** a shorter structured report written for hiring: fit against the requirement, strengths, concerns, communication and role scores, and a recommendation line. It has no coaching tips and no applicant facing PDF. The employer sees it on the requirement and as a PDF. Recruitment staff and admins can see it too.
7. **Applicant never sees it:** enforced in the projection layer (`projections.js`), not just the screen. A payment by the applicant never unlocks it. The applicant sees only "completed on <date>".
8. **Expiry:** an assignment expires after 14 days; the credit returns.
9. **Limits:** 25 assignments an hour per business, 200 a day site wide, and no assignment above the credits held.
10. **Data:** new tables for credit packs and spends (a ledger, never edited), assignments, and employer reports. One additive migration. The ledger and the report rows are append only, like the admin notes.

## Build slices (each shippable on its own)
1. **Credits and payment:** buy packs, ledger, Razorpay order and webhook for the business. Tests with the fake Razorpay.
2. **Trigger and notify:** the "Offer a SERA session" action, the status, the banner and the email.
3. **Assign and consent:** assignment, applicant card, consent, expiry, credit return.
4. **Run the session:** reuse `start-call` with an `assigned` kind that skips the personal one-per-email check but enforces the assignment rule. Vapi squad and rounds untouched.
5. **Employer report:** a new report builder on the existing transcript, the employer PDF, and the projection rules that hide it from the applicant.

## Open questions for the owner
- Price per session and the pack sizes; refund terms.
- May a business assign to a person who has not applied (invite by email)? Recommended: no, applicants of its own requirements only.
- Does the applicant get a copy of their transcript or scores? Recommended: no (matches the list).
- Retention: how long the employer report is kept (recommended: same as the requirement, then deleted on the person's erasure request).
- The consent wording for `employer_session`.

## Not in this spec
The personal interview, its report and PDF, round timings and squad prompts.
