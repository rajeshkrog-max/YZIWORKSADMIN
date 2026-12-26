# 0019 EMT jobs on "On YZI Works", apply with a CV

Status: built locally 2026-12-23, not deployed. Amended the same day (below). Reverses the one list of spec 0018: `/work` has two tabs again.

## Owner request
EMT jobs were buried among web jobs. They show under **On YZI Works** without the name "EMT HR Solutions", with **Prepare** (Sera interview) and **Apply** (CV upload, then "Thanks for applying for this role. Our recruiter will get in touch for next steps if your profile matches."). All other board jobs are under **Around the Web**, with **Prepare** and **Apply** (opens the job's own listing).

## Design
- Tabs on `/work`: `On YZI Works` (default; YZI's own jobs plus feed jobs with source `oneemt`, newest first) and `Around the Web` (`?feed=web`: `remotive,arbeitnow,freelancer`). The tab sets the `source` filter of `/api/marketplace/feed-jobs`.
- `YZI_SOURCES` in `netlify/lib/marketplace/feedJobs/normalize.js` lists the boards shown as YZI's own. `feedJobOut` answers those with `applyVia: 'yzi'` and no board name, link or company; the listing text is cleaned by `withoutBoardName`. The internal `source` key stays in the answer (Prepare needs it).
- Apply for `applyVia: 'yzi'`: signed in only (a guest goes to `/signin` and returns to the form with `?apply=<id>`). `POST /api/marketplace/feed-jobs/:id/apply` takes the PDF itself (5 MB, `%PDF-` checked), stores it in R2, keeps one application per person and job (a repeat answers `already`), and logs it. The application survives deletion of the listing.
- Recruiters (HR rights): `/recruitment/web-applications` lists applications; each CV download is logged first.
- Practice is renamed **Prepare** in every user-facing text.
- Tables: `feed_job_applications`; enum value `feed_job_application` (its own migration, `20261223000000`, applied before the table, `20261223000100`).

## Open points (owner)
1. The consent line in the apply form ("Applying shares your CV, name, email and phone number with our recruiter for this role") needs approval.
2. Should the recruiter get an email for each application? Not built; today they look at `/recruitment/web-applications`.
3. The board name is hidden in the app, but the EMT listing is still read from its public endpoint; EMT's permission was given by the owner (spec 0016).

## Verified
`server/marketplace/feedApply.test.js` (name never exposed, 401/404/415/422, stored once, HR list and logged CV, survives listing deletion); full `npm test`, lint and build pass. Not yet checked in a browser or with a real recruiter account.

## Amendments, 23 Dec
- EMT jobs show the company as "Confidential Employer" with a shield-check logo: EMT is a recruiter, not the employer.
- EMT applications are screened by our recruiters, who forward the CVs that fit to the employer by hand. Nothing goes to EMT or the employer automatically, and a candidate never applies on EMT's own page.
- Save, Prepare and Apply all need an account. A guest pressing Apply on a web job signs in first and comes back to that job; the link itself is still in the public job data, so this gate is in the page only.
- Source `campus`: hand picked fresher hiring pages in `netlify/lib/marketplace/feedJobs/campusJobs.js` (Genpact campus, TCS National Qualifier Test, HCLTech freshers), under Around the Web, Apply opens the company's page. To add or retire one, edit the list and deploy. The TCS link was sent twice and is listed once. The description texts are short and general: check them against each page.
- Prepare is the strongest button on a card.
