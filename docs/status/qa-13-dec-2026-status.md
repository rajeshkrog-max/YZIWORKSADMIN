# QA list of 13 December 2026: where each item stands

Written 18 December 2026, updated 21 December 2026. The list has 20 items.

How to read the "Live?" column:

- **Live** means it is on yziworks.com now.
- **Built here** means it is finished and tested on the computer, but not yet on the live site.

## Summary

| Count | What |
|---|---|
| 17 | Done as asked (item 5 included, but its real speed cannot be measured here) |
| 2 | Done, but in a different way than the tester wrote (items 2 and 14) |
| 1 | Answer only, no code needed (item 1) |

Item 12 is done for skills; its city half waits for the location files. Items 12 and 18 are built here and wait for a deploy.

## Item by item

| # | What the tester asked | Status | Live? | How to see it |
|---|---|---|---|---|
| 1 | What does a WhatsApp code cost? | Answer only. MSG91's public price is about 0.115 rupees per code, plus GST, plus 500 rupees a month per number. Your real bill was not checked. | n/a | Your MSG91 dashboard |
| 2 | Reject made up email domains | Done differently. Instead of a list of common domains, the site checks that the domain can receive mail and blocks about 50 throwaway domains. College and company emails still work. | Live | Sign in with a typed email like `a@notarealdomain123.com` |
| 3 | Back button on My profile | Done | Live | My profile |
| 4 | "Apply Now" makes no sense when signed in | Done | Live | Home page, signed in |
| 5 | Slow banners on an 8 GB Windows laptop | Done as far as we can. Big images were made smaller. Real speed on that laptop cannot be measured from here. | Live | Ask the tester to try again |
| 6 | Business form needs a phone number with a WhatsApp code | Done | Live | /business |
| 7 | Hide menu options that do not fit the profile | Done for business only accounts | Live | Sign in as a business |
| 8 | Meet Ai Sera page has no top menu | Done | Live | /meet-sera |
| 9 | About Us is not underlined when you are on it | Done | Live | Top menu |
| 10 | Terms back link goes home, not to the last page | Done | Live | My profile, then Terms |
| 11 | "Not given" should say "Not applicable" | Done | Live | My profile, HR job edit |
| 12 | Skills have no preset list | Done for skills. The starter list of 125 skills is in, and there is now a **Lists** tab in the HR workspace: search skills, see how many profiles and jobs use each (never who), approve a skill people typed, rename, switch off and on, and merge a duplicate into the right skill. The old name keeps working after a rename or merge. **Cities are not on this screen yet**, because they need the PIN and State files from the team. | **Built here** | HR workspace, Lists |
| 13 | Show the real file name of an uploaded résumé | Done. Résumés uploaded before this change keep the old label. | Live | My profile |
| 14 | Clearer text on the tries message | Done, with different words. It says "You have 3 tries every 30 days" because tries come back on a rolling basis, not on one fixed date. | Live | Skill check page |
| 15 | "My Work" should read "My work" | Done | Live | Top menu |
| 16 | City and skill filters should be text boxes that start after 3 letters | Done. The filter now starts at 3 letters, as the tester asked. | Live | Find Work |
| 17 | Businesses should not see Find Work or My Work | Done | Live | Sign in as a business |
| 18 | Block a phone number already in use, before the code step | Done. Both Early forms ask the server as soon as the phone box is left, and again on Submit, before any code is sent. Builder and Partner are checked separately. A number is remembered only after the WhatsApp code is proven for that exact number, so nobody can lock out a number they do not hold. Only a scrambled version of the number is kept. Numbers that applied **before** this change are not known, so the block works from now on. | **Built here** | Apply twice with the same number |
| 19 | The close ✕ on popups should stay in view | Done for the Early Builder form, the Early Partner form and, now, the Contact Us popup in the footer. The Contact Us popup now scrolls on short screens. | Live | Open a popup on a small screen |
| 20 | Make clear that Google sign in is needed for businesses, and let people link Gmail later | Done. /business shows Continue with Google first. My profile has an Add Google card. | Live | /business, My profile |

## What is still open

1. **Item 12, cities.** Cities on the Lists screen (State filter, add a town, set a State, merge cities) wait for the PIN and State files from the team.
2. **Item 5.** Needs the tester to try again on the laptop.
3. **Item 1.** Check the real price in your MSG91 account.
4. **Item 18, older applications.** The block only knows numbers that apply from now on.

## What is waiting for your yes to go live

- Item 16: filters start at 3 letters (already live, see above).
- Item 12: the Lists tab for skills (needs a backend deploy and one database migration).
- Item 18: the duplicate phone block (needs a backend deploy).

## One thing to know

The Early forms never checked the WhatsApp code on the server. The browser widget checks it and the server trusted the form. This change checks it on the server only for the duplicate block. A script could still send an application email without a code, as before. Closing that fully is a separate decision.
