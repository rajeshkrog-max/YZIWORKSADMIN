# QA list of 13 December 2026: where each item stands

Written 18 December 2026. The list has 20 items.

How to read the "Live?" column:

- **Live** means it is on yziworks.com now.
- **Built here** means it is finished and tested on the computer, but not yet on the live site.

## Summary

| Count | What |
|---|---|
| 15 | Done as asked (item 5 included, but its real speed cannot be measured here) |
| 2 | Done, but in a different way than the tester wrote (items 2 and 14) |
| 1 | Answer only, no code needed (item 1) |
| 1 | Not built, on purpose (item 18) |
| 1 | Only half done (item 12) |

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
| 12 | Skills have no preset list | Half done. A starter list of 125 skills is in, and skills typed by HR or admins are approved at once. The HR screen to merge or approve skills people typed is **not built yet**. | Live (list only) | Add skills on My profile |
| 13 | Show the real file name of an uploaded résumé | Done. Résumés uploaded before this change keep the old label. | Live | My profile |
| 14 | Clearer text on the tries message | Done, with different words. It says "You have 3 tries every 30 days" because tries come back on a rolling basis, not on one fixed date. | Live | Skill check page |
| 15 | "My Work" should read "My work" | Done | Live | Top menu |
| 16 | City and skill filters should be text boxes that start after 3 letters | Done. The filter now starts at 3 letters, as the tester asked. | **Built here** | Find Work |
| 17 | Businesses should not see Find Work or My Work | Done | Live | Sign in as a business |
| 18 | Block a phone number already in use, before the code step | **Not built, on purpose.** See below. | n/a | n/a |
| 19 | The close ✕ on popups should stay in view | Done for the Early Builder form, the Early Partner form and, now, the Contact Us popup in the footer. The Contact Us popup now scrolls on short screens. | Forms: Live. Contact Us popup: **Built here** | Open a popup on a small screen |
| 20 | Make clear that Google sign in is needed for businesses, and let people link Gmail later | Done. /business shows Continue with Google first. My profile has an Add Google card. | Live | /business, My profile |

## What is still open

1. **Item 12, the HR screen.** Merging and approving skills that people typed. It waits for the location files from the team. Until then, typed skills are kept but not merged.
2. **Item 18, same phone number.** The error in the tester's screenshot said "Failed to send email report". That was the dead works@ email address, which is fixed (batch B). It was not a real duplicate phone problem. The Early forms store nothing except the email that is sent, so there is no list of earlier phone numbers to check. Blocking duplicates would need a new stored list, and it could wrongly stop a real person who applies twice. We recommend leaving it as it is unless you want it.
3. **Item 5.** Needs the tester to try again on the laptop.
4. **Item 1.** Check the real price in your MSG91 account.

## What changed since the last deploy (needs your yes)

- Item 16: filters start at 3 letters.
- Item 19: the Contact Us popup in the footer scrolls on short screens, and its close button stays in view.
