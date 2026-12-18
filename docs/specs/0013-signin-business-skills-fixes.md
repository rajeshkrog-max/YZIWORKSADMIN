# 0013. Sign in, business and skills fixes from the 13 Dec QA list

**Date**: 2026-12-17
**Status**: In Progress

## Summary

This covers the rest of the 13 December QA list (items 2, 6, 7, 12, 17 and 20), plus inviting a team member by email. You asked for the choices that large job and work apps make. Each part is small and can ship on its own.

## Context

Typed emails are not checked, so made up addresses get in. A business can register with no phone number. Business accounts see job seeker menus. Anyone filling a profile or a job can type a new skill, and the profile picker only offers skills already on a public job (there are none today). A person who joined by WhatsApp cannot later add a different Google account. An owner cannot give a role to someone who has not signed in yet.

## Requirements

**User stories**:
* As the team, we want fewer fake emails and phone numbers so that records are usable.
* As a business, I want menus that match what I do.
* As a job seeker, I want to pick skills from a clean list.
* As a person who joined by WhatsApp, I want to add my Google account and keep one account.
* As an owner, I want to give a role by email before that person has signed in.

**Acceptance criteria**:

Typed email (item 2)
* **AC-1**: A typed email is refused when its domain cannot receive mail (no mail server record and no address record, or a record that says it accepts none) or is a known throwaway provider. College and company domains are accepted.
* **AC-2**: If the domain lookup fails or takes more than 3 seconds, the email is accepted. A network fault never blocks sign in or a paid interview.
* **AC-3**: AC-1 applies where an email is typed and not proven: a new account by WhatsApp sign in, and the Meet Ai Sera typed email. Google sign in and existing accounts are never refused. In Meet Ai Sera the check is skipped when that email already has a reservation, a session or a payment, so nobody loses an interview they paid for.

Business phone (item 6)
* **AC-4**: A new business needs an Indian mobile number confirmed by a WhatsApp code. If it equals the account's own confirmed number, no new code is asked.
* **AC-5**: Changing the number of an existing business needs a code for the new number. Other edits do not. Businesses already registered are not forced to add one.

Menus (items 7 and 17)
* **AC-6**: An account with a business and no job seeker profile does not see Find Work or My Work in any menu. An account with both sees them. HR, admins and owners are unchanged. The pages still open by address.

Skills (item 12)
* **AC-7**: A starter list of common skills is offered in the profile, job and talent search pickers even when no public job uses them.
* **AC-8**: A new skill typed by a job seeker is saved on their profile and offered only to them until it is on a public job or approved. A new skill typed by HR or an admin is approved at once.
* **AC-9**: Find Work filters still list only skills on public jobs (spec 0010 AC-4).

Link Google (rest of item 20)
* **AC-10**: A signed in person with no Google account linked can link one from My profile after a fresh WhatsApp code for their own number. The Google email becomes the account email, and Google sign in then opens the same account.
* **AC-11**: Linking is refused, with nothing changed, when the Google account or its email already belongs to another account, or when the old email has a Sera report made with Google (they should sign in with that Google account instead).

Invite by email
* **AC-12**: An owner can give HR or admin to an email that has no account, or whose account never signed in with Google. The role does nothing until that exact email signs in with Google, then works at once. The Team page shows it as waiting. Removing it works as for any role.
* **AC-13** (changed on 2026-12-18 at the owner's request, so the invited person may use a typed email or Google as they wish): a typed email may open an account that holds a waiting role, but it never gets the rights, because rights need an email proven by Google. Such an account can link only the Google account with the same email (409 `role_needs_same_email`), so a stranger who types the invited address cannot move the role to their own Gmail.

## Options considered

| Part | Chosen | Also considered |
|---|---|---|
| Typed email | Domain can receive mail, plus throwaway block | Allow only Gmail, Outlook and similar (turns away college and company users) |
| Business phone | Required, with a code | Required, no code (wrong numbers get in) |
| Menus | Follow what the account does | Hide for every business account (a person with both loses them) |
| Skills | Curated list, typed ones wait for approval | Fixed list only (people cannot add a real missing skill) |
| Different Gmail | Link Google, after a fresh code | Leave two separate accounts |
| Role before sign in | Invite by email | Ask the person to sign in first (works today, stays as a fallback) |

## Decision

**Chosen option**: the "Chosen" column above. All six parts extend what exists. No new service.

## Rationale

These are the usual patterns: check that a domain can receive mail instead of allowing a fixed list, confirm an employer's phone, keep a central skill list while still allowing suggestions, ask for a fresh proof before adding a sign in method, and invite team members by email. The code step costs about 14 paise and happens once per business. Login rules fail open so a DNS fault cannot stop an interview.

## Feature design

**Data model**: one migration. `tags.approved_at timestamptz` null (skills only; this column is already designed in spec 0011, so 0011 must reuse it and not add it again). Backfill every existing skill except those whose creation log reason is `profile`. For each starter skill: approve an active skill with the same slug or name if one exists (even one a job seeker typed), otherwise insert it approved. Nothing else changes: an invite is a `users` row with no `google_sub` and no `email_verified_at`, plus its `admin_grants` row.

**API surface**:
| Endpoint | Change | Auth | Errors |
|---|---|---|---|
| `POST /api/marketplace/auth/email` | domain check before a new account; refuses accounts with a role | none | 422 `email_domain`, 409 `google_sign_in_required` |
| `POST /api/sera/login` (typed email) | domain check | none | 422 with a plain message |
| `POST` and `PUT /api/marketplace/me/business` | take `contactPhone` and, when needed, `msg91Token` | signed in, verified email | 422 `phone_not_verified` |
| `GET /api/marketplace/me` | adds `hasProfile` | session | none |
| `GET /api/marketplace/tags?kind=skill` | adds approved skills; cap 500 | none | 400 |
| `POST /api/marketplace/me/google` (new) | `accessToken`, `msg91Token` | signed in | 401, 409 `google_in_use`, `sera_report_on_old_email`, `already_linked`, `role_needs_same_email`, 422 `phone_missing`, `phone_not_verified` |
| `POST /api/marketplace/hr/team` | creates the pending account when the email is unknown | owner, Google session | 409, 403, 422 |

**Value sourcing**:
| Action | Value | Source |
|---|---|---|
| Domain check | mail and address records | a resolver passed in by the server (`dns/promises`), so the `netlify/lib` module stays pure |
| Domain check | throwaway domains | a data file in `netlify/lib/` (about 50 well known services written by hand; a longer open list needs your yes to download) |
| Business sign up | phone to compare | `users.phone` of the viewer |
| Business sign up | proof | MSG91 widget token, checked by the existing `otpVerified` |
| Menus | has business, has profile | `me.employer`, `me.hasProfile` (from `viewer.candidateProfileId`; that row is made only by saving a profile or applying for a job, not by opening the page) |
| Skill picker | list | skills on public jobs, plus own, plus `approved_at` set, all active |
| Starter skills | names | drafted by us (125 names in the migration), approved by you before the deploy |
| Link Google | email, sub | `verifyGoogleAccount` on the access token |
| Link Google | old report | `latestGoogleSeraSession(users.email)` |
| Invite | role, inviter | request body `role`; `viewer.userId` |

**Key invariants**: one account per email, phone and Google account. Rights need an email proven by Google. Accounts are never merged. Every grant, link and skill approval is logged.

**Security model**: linking needs a live session and a fresh code, and signs out older sessions. An invited email gives rights only to whoever Google proves owns it. A mistyped invite gives rights to that other address, so the Team page shows waiting invites with a Remove button.

**Critical test scenarios**:
* Made up domain refused, college domain accepted, lookup timeout accepted: **AC-1**, **AC-2**, **AC-3**
* Business without a proven number refused; own number needs no code: **AC-4**, **AC-5**
* Menu for business only, both, and HR: **AC-6**
* Starter skill offered with no public jobs; typed skill hidden from others: **AC-7**, **AC-8**, **AC-9**
* Link succeeds; refused for a used Google account and for an old Sera report: **AC-10**, **AC-11**
* Invite, then first Google sign in gets HR; a typed email on that account gets no rights and cannot move the role: **AC-12**, **AC-13**

## Build plan

1. Invite by email: `admins.js`, the typed email guard in `users.js`, Team page text and waiting badge. Satisfies **AC-12**, **AC-13**
2. Menus: `hasProfile` in `meOf`, then Navbar, MpShell and AccountMenu. Satisfies **AC-6**
3. Business phone: server check and the form with the code step. Satisfies **AC-4**, **AC-5**
4. Email domain check: one async module used by both routes (not inside `isValidEmail`, which Google sign in shares). Satisfies **AC-1**, **AC-2**, **AC-3**
5. Skills: migration, starter list for your review, suggestions, picker cap. Satisfies **AC-7**, **AC-8**, **AC-9**
6. Link Google: endpoint and the My profile button. Satisfies **AC-10**, **AC-11**

New server files must be added to `RUNTIME` in `scripts/deploy-yzivps.sh`.

## Consequences

**Positive**: cleaner records, one account per person, roles can be set up ahead of time.

**Negative**: business sign up takes one more step. A rare real domain with broken records is refused. The throwaway list goes stale and needs a refresh now and then. Until the Lists screen (spec 0011) is built, typed skills cannot be approved or merged, so they stay private to their author.

**Neutral**: changes spec 0007 AC-1 (a role by email no longer needs an existing account). A linked Gmail can take its own Sera interview, as any new email can today. Meet Ai Sera cost rules are unchanged.

## Follow-up

- [ ] Build the HR Lists screen with merge (spec 0011, AC-9 to AC-11) once the location files arrive.
- [ ] Spec 0011's migration must not add `tags.approved_at` or its backfill again, since this spec brings them.
- [ ] Fetching the open throwaway domain list is a download, so ask before doing it.
- [ ] Privacy text: say that a team invite stores the email before first sign in.
- [ ] Later: email the invited person.

## Build notes

- Built on 2026-12-18, not yet committed or deployed. The invite creates the account row at once (email only), so the Team page can show it as waiting.
- The domain check is skipped on developer machines (`SERA_ALLOW_MOCK_LOGIN=1`) unless `MARKETPLACE_EMAIL_CHECK=1`. Production never sets the first.
- `/api/marketplace/me` now also returns the person's own confirmed `phone`, which the link Google step needs to send the code.
- The test database drops the starter skills (like seeded cities) unless a test asks for `seededSkills: true`.
- Before the deploy: you review the 125 starter skills in `prisma/migrations/20261218000000_skill_approval/migration.sql`.
