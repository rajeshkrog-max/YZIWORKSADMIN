# 0010 · Cities, skills and the gaps found on the live site

**Status**: Superseded by [0011](../0011-pin-state-city-tag-lists/index.md)
**Date**: 2026-12-05
**Authorized by**: the owner, during /develop ("investigate for problems more deeply then fix everything", 5 Dec 2026, after the first live walkthrough)

## Owed decision

How cities and skills come into the marketplace, and the fixes for the other gaps the live walkthrough found. Specs 0007 to 0009 assumed tags already exist: cities and skills only arrived through a CSV import or Add from JD, so on the fresh live site nobody could add an on site job by hand, and candidates outside an existing city could not finish a profile or apply.

## Assumption built on

Following Naukri, LinkedIn and Indeed (a fixed location list with search, free skill entry with suggestions):

1. **Cities are seeded.** A migration adds the main Indian cities (every state and union territory capital and the larger cities, with their state), skipping any that exist. HR and candidates pick by typing (search over all active cities). A city that is still missing can be typed in: HR on any job form, a candidate on the profile (one new city per save, the spec 0009 label rules: 2 to 40 letters, digits, spaces, `&`, `-`, `.`; an existing name is reused).
2. **Skills are typed with suggestions.** Candidates see suggestions from skills on public jobs plus their own (so a hidden job's skills stay private, spec 0008), and may add up to 5 new skills per save with the same label rules. HR may add up to 5 new skills per save on Add a job and Edit job, not only from a JD.
3. **Find Work filters list only what has public jobs**: cities and skills on at least one public job (`GET /api/marketplace/tags?scope=jobs`). The profile and the job forms ask for every active city (`scope=all`). With no `scope` the old answers stay.
4. **Company search follows what people can see.** Spec 0007 AC-17 (Jira YW-3) shows the real company to every signed in person, so every signed in person may also search by it. Guests still search the masked columns only. Amends spec 0008 AC-4.
5. **Interviewing needs a time.** Moving an applicant to Interviewing asks for the interview date and time (the data model's `interview_at`, required by the spec 0006 state machine); HR sees it on the card. Amends spec 0008 AC-18.
6. **Intake per IP limit is 60 an hour** (was 20), so one office sharing an IP is not blocked before each person's own 30. Amends spec 0009 AC-9.
7. **Small fixes:** an unknown address shows a "Page not found" page with the site bar and a way back; a résumé error clears after a successful upload or remove.

## Code area

`prisma/migrations/*_seed_cities`, `server/db/tags.js`, `server/db/publicTags.js`, `server/db/jobs.js`, `server/db/candidateProfile.js`, `server/db/hrApplications.js`, `server/db/signedInJobs.js`, `server/marketplace/*`, `netlify/lib/marketplace/profileRules.js`, `src/pages/{Profile,Jobs,HrJobEdit,NotFound}.jsx`, `src/components/marketplace/{CityPicker,ApplicantCard,ResumeBlock}.jsx`, `src/App.jsx`.

## Requirements

- AC-1: A fresh database has the seeded cities; Add a job can save an on site job in a city that was never imported; a missing city can be typed and is created once (case and spaces ignored).
- AC-2: Edit job can set a new city and add new skills.
- AC-3: A candidate can pick any seeded city, type a missing one, and add new skills; the profile becomes ready.
- AC-4: Find Work's city and skill filters list only cities and skills on public jobs.
- AC-5: Any signed in person finds a masked job by its real company; a guest does not.
- AC-6: Interviewing without a valid date and time is refused; with one, it is stored and shown.
- AC-7: The 21st intake run from one IP in an hour is allowed (up to 60); each person's 30 still holds.
- AC-8: An unknown address shows Page not found with the navigation bar; a résumé error clears after the next success.

## Ratify

This decision was recorded by /develop, not deliberated. Run `/architect cities and skills` to deliberate and ratify it. Until then it stays flagged as an owed decision; it does not block marking the feature `done`.
