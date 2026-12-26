# 0017 One account for Meet Sera and Find Work

Status: built locally 2026-12-22, not deployed. Owner request: "one login for both Meet Sera and the rest, same app and same database; only sign in and sign up pages; if a user is already signed in they just pay for the interview."

## Decisions

1. **The marketplace sign in is the only sign in.** `/signin` (with `?new=1` for sign up) already does Google, WhatsApp OTP and typed email plus WhatsApp, and already knows `next`. Meet Sera no longer has its own form.
2. **Sera reads the person from the site session cookie.** `POST /api/sera/member-login { route, studentCode?, practiceJobId? }` takes nothing about identity from the body. It needs the same site Origin and `X-YZI-Client: web` as every marketplace write. The server turns the cookie into the person with `handleMarketplace.identityOf(req)` (the same cookie check the marketplace uses, rights from the database every time).
3. **Same rules as the old login after that.** The shared part of `/api/sera/login` was moved, unchanged, into `openSeraSession()` in `server/index.js`: Practice job, the interview this email already has, student code, typed email domain check, existing payment credit, one interview per email. `/api/sera/login` still exists and calls the same function.
4. **Trust levels carry over.** A Google sign in proves the email (`emailVerified` true). A WhatsApp or typed email member has a verified number and an unproven email, so their Sera session is "typed": it reopens an earlier interview only from the same number, and an admin or owner email is refused unless Google proved it. Demo marketplace accounts cannot start Sera.
5. **Already signed in means no second login.** Start, Practice and the student path go to the upload at once. A guest is sent to `/signin?next=/meet-sera?...` and comes back to the same screen. Sign Out on the Sera screens also ends the site session.
6. **Student codes stay.** After sign in the student path asks for the campus code only. A rejoin code or a `?rejoin=` link opens the older card.
7. **The marketplace must never take Sera down** (AGENTS.md rule). If `member-login` answers `unavailable` (database off), the page opens the older sign in card and the interview works as before.

## Existing people

One account already means one email: Sera sessions and reservations are keyed by email and `users.email` is unique, so a person who signs in with the same email sees the interview and payment they already have. The launch snapshot (`scripts/mark-legacy-sera-users.mjs`, spec 0006 call 7) created user rows for earlier Sera emails. A person who used Sera with a typed email and a different Google email has two people to the system; nothing merges them silently.

## Not done

- Removing the old Sera card and `/api/sera/login`, `/api/sera/phone-login`: kept for rejoin links, the database fault fallback and old cached pages. Remove after a release cycle.
- Merging two accounts of the same person with different emails (needs an owner decision and proof of both).

## Verification

`server/practiceFlow.test.js` (4 tests): a guest is told to sign in; another site's Origin and a missing header get 403; the body cannot change who signs in; Practice works through it; a payment made the old way is found. Browser: guest Practice, `/signin` and back to the upload; plain start while signed in; Sign Out ends the site session.
