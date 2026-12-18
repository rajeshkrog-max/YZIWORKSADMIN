# 0011. Locations by PIN code, and an HR screen for cities and skills

**Date**: 2026-12-05
**Status**: Proposed
**Supersedes**: [0010](../0010-tags-and-live-gaps/index.md)

## Summary

People will give a location the way other Indian sites ask for it: a 6 digit PIN code fills the State and City, or they pick a State and then a City. Cities come from the government list of towns, so nobody types a new city any more, and HR gets one screen to fix and merge cities and skills. Only HR can search a hidden employer by its real name. The other fixes recorded in spec 0010 stay as they are.

## Requirements

**User stories**:
- As a candidate, I want my PIN code to fill my State and City so that I give my location quickly and correctly.
- As HR, I want on site and hybrid jobs to carry a PIN code so that we know where the work really is.
- As HR, I want one screen to fix, switch off and merge cities and skills so that the lists stay clean.
- As HR, I want to find a job by the real employer name, while others cannot probe hidden names through search.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: A fresh database holds the PIN data and the official towns. Every PIN row and every town carries a State from one fixed list of states and union territories. The 220 cities already seeded keep their id and slug. Running the data load twice adds nothing, and loading newer files never undoes a rename, a merge or a switched off entry.
- **AC-2**: On the profile and on both job forms, a known PIN fills State, and fills City when the town rule finds exactly one town. The person may change City inside that State. A well formed PIN we do not know shows a "please check it" warning; the person may keep it and pick State and City. A PIN that spans two States asks which one.
- **AC-3**: Without a PIN, the person picks State and then City from the list. No form, import or API call creates a new city; a request that tries is refused. Saving a record that has a city but no PIN works only where AC-4, AC-5, AC-6 and AC-7 allow it (for example remote candidates and drafts).
- **AC-4**: A candidate whose work mode is not remote is ready only with a PIN and a city; when we know the PIN, the city must be in one of its States. A remote candidate needs neither. Profiles saved before this change keep their data, show "Add your PIN code", and their past applications are untouched.
- **AC-5**: A job whose work mode is not remote cannot be added as open by hand, published from a draft, switched Visible on, or saved while Visible, without a PIN, or with a known PIN whose States do not include the State of its city. The refusal says why. Jobs already Visible without a PIN when this ships stay visible, carry a "PIN needed" mark in the HR job list, and meet the rule on their next save or Visible switch.
- **AC-6**: A CSV file may carry optional `pincode` and `state` columns. A city is matched by name or old name. An empty city cell on a row that is not remote takes the town the PIN suggests, and the row fails when the PIN suggests none. An unknown city, a name found in several States with no `state` or `pincode` to settle it, a badly formed or unknown PIN, or a PIN whose States do not include the city fails only that row with the reason. A valid row without a PIN imports hidden, as every import does today.
- **AC-7**: Add from JD matches the city against the list and never creates one. It fills the PIN only when we know it and its six digits appear in the document (a single space after the first three is allowed). If the PIN and the matched city disagree on State, the draft keeps the city, leaves the PIN empty and tells HR. The draft saves without a PIN; publishing needs it.
- **AC-8**: A job PIN never appears in any answer or page for guests or for signed in people who are not HR. A candidate PIN is seen only by that candidate and by HR where the applicant profile is already shown.
- **AC-9**: A Lists screen for cities and skills is open to HR, admins and owners only (others get 401 or 403). It searches by name, filters by State, shows how many profiles, jobs and employers use each entry, and has views for All, Not approved (skills), Switched off, and No State (cities).
- **AC-10**: On that screen HR can rename, switch off and on, approve a skill, add a town that is missing, and set the State of a city that has none. A name or old name already in use is refused. Every change is logged in the activity log (entity `tag`) with who did it.
- **AC-11**: Merging one entry into another moves every use to the target without double entries, keeps the old name findable, and switches the old entry off for good. The target must be active, of the same kind and, for cities, in the same State (a city with no State may merge into any). Merging into a skill approves it. A merge that would leave two identical live jobs (same company name, title and city, among jobs that are open or Visible) changes nothing and names those jobs.
- **AC-12**: Skills work as before: typed with suggestions, at most 5 new ones per save. A skill a candidate typed stays private to them until it is on a public job or HR approves it.
- **AC-13**: Only HR, admins and owners find a masked job by searching its real company name. Guests and other signed in people search the masked text only, while signed in people still see the real name on the job. The title and text of a masked job already have the name blanked in `public_jobs`, and the others search only those columns.
- **AC-14**: These stay true: moving an applicant to Interviewing needs a date and time; intake allows 60 runs an hour for one IP and 30 for one person; Find Work filters list only cities and skills on public jobs, with cities shown as "City, State"; an unknown address shows Page not found; a résumé error clears after the next success.

## Decision

**Chosen option**: Option 2: PIN code, State and City, backed by our own copy of government data.

Load the India Post PIN directory and the government list of towns into our own database, ask for a PIN wherever a job or candidate is tied to a place, stop creating cities from typed text, give HR a Lists screen with merge, and limit real company name search to HR (basis: your 5 Dec answers; large job sites keep a fixed location list and let it be cleaned centrally).

## Feature design

**Data model sketch**:

| Table | Change |
|---|---|
| `postal_codes` (new) | `pin_code char(6)`, `state text`, `district text`, `office_names text[]` default empty. Primary key (`pin_code`, `state`, `district`). Check `pin_code ~ '^[1-9][0-9]{5}$'` |
| `tags` | add `search_aliases text[]` default empty (old and other names, in matching form), `source_code text` null unique (the government town code), `approved_at timestamptz` null (skills only), `merged_into_id uuid` null referencing `tags`. Check: a merged tag is inactive and never points to itself |
| `candidate_profiles` | add `pin_code char(6)` null, same format check |
| `opportunities` | add `pin_code char(6)` null, same format check |

No foreign key from `pin_code` to `postal_codes`: a data refresh may drop a PIN that old rows still carry. The server checks the PIN when it is written.

State is not stored on profiles or jobs. It is the `state` of the chosen city tag.

The state list lives in a new module `netlify/lib/marketplace/indianStates.js`: one official spelling per state and union territory, plus the other spellings used by the two source files.

City slugs: existing rows keep theirs. A new town takes `tagSlug(name)`; if that is taken, `tagSlug(name)` + `_` + `tagSlug(state)`.

**Tag states**: active ⇄ switched off. Active or off → merged (off, with `merged_into_id`; it can never be switched on). Skills also go not approved → approved (one way).

**Data load**:
- `scripts/gen-location-seed.mjs` reads the two government files from a folder outside the repo and writes seed migrations. The raw files are not committed, but the seed migrations made from them are.
- Every existing skill gets `approved_at` set by the migration, except those whose creation entry in the activity log has reason `profile` (typed on a profile).
- Town names are cleaned (drop words such as "Municipal Corporation" or "Nagar Panchayat"). `netlify/lib/marketplace/cityOverrides.js` holds hand fixes and other names (for example "Greater Mumbai" shown as "Mumbai", also found as "Bombay").
- A town matches an existing city tag by `source_code`, or on the first load by cleaned name or alias inside the same State; the match stores the code. Existing tags are never deleted; a seeded city missing from the government list stays.
- The generator fails unless each of the 220 seeded cities is matched to a government town or listed in `cityOverrides.js` as one town code or as "keep standalone", so no second copy of a large city appears.
- A district correction table in the generator fixes old State entries in the PIN file (for example Telangana, Ladakh and the merged union territory). It fails on a State spelling it does not know. Rows with no usable State are left out, rows with no district keep an empty one, and both are printed with the counts.
- Refresh: run the generator on newer files. It replaces `postal_codes` as a whole in one transaction and adds or links towns by `source_code`; it never changes the label or the active state of an existing tag.

**Name matching**: one shared function in `netlify/lib/marketplace/placeNames.js`, used by the generator, CSV import, Add from JD, rename and duplicate checks: lower case, "&" read as "and", dots and other punctuation removed, spaces collapsed. Old names count as taken (for cities, within the State).

**Town rule for a PIN** (used by AC-2): take the `postal_codes` rows for the PIN and the active towns of that State. (1) Drop post office suffixes (`H.O`, `S.O`, `B.O`, `G.P.O`) from office names; if exactly one town matches an office name or alias, suggest it. (2) Otherwise, if exactly one town matches the district name or an old name, suggest it. (3) Otherwise suggest nothing.

**API surface**:

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/api/marketplace/locations/states` | GET | none | `states[]` | signed in | 401 |
| `/api/marketplace/locations/pins/:pin` | GET | pin | `pin`, `places[{state, district}]`, `suggestedCity` or null | signed in | 401, 422 bad format, 404 unknown (the form then warns and lets the person pick) |
| `/api/marketplace/tags` | GET | `kind=city`, new `state` | up to 1000 towns of that State with `label`, `state`, `aliases`. Without `state`, and with `scope=jobs`, answers as today | as today | 422 unknown state |
| `/api/marketplace/hr/tags` | GET | `kind=city`, new `state` | towns of that State | HR | 422 |
| profile save | existing | new `pinCode`; `newCity` removed | profile with `pinCode` | candidate | 422 `pin_code`, 422 `city` |
| HR job add and edit | existing | new `pinCode`; `newCities` removed | job with `pinCode` | HR | 422 `pin_code`, 422 `city_tag_id`, 422 `new_tags` |
| Visible switch and publish | existing | none new | job | HR | 422 `pin_required` |
| `/api/marketplace/hr/lists` | GET | `kind` (city or skill), `q`, `state`, `view`, `cursor` | entries with use counts, `nextCursor` | HR | 401, 403, 422 |
| `/api/marketplace/hr/lists/cities` | POST | `label`, `state` | entry | HR | 409 `duplicate`, 422 |
| `/api/marketplace/hr/lists/:id` | PATCH | one of `label`, `active`, `approved: true`, `state` | entry | HR | 404, 409 `duplicate`, 409 `merged`, 422 |
| `/api/marketplace/hr/lists/:id/merge` | POST | `intoId` | target entry, counts moved | HR | 404, 409 `merge_conflict` with job refs, 422 |

The limit of 1000 towns for one State fits the official urban town list; look at it again if village or census towns are ever added. HR means `canManageJobs` everywhere in this spec, so employer members count as not HR.

A profile or job save that still sends `newCity` or `newCities` is refused with 422 and the message "Please reload the page and try again.", which a page left open from before the deploy already shows as it is.

Entries on the Lists screen are cities and skills only; engagement types, industries and languages are refused.

**Value sourcing**:

| Action | Value produced or shown | Source |
|---|---|---|
| PIN lookup | States and district | `postal_codes` rows for the PIN |
| PIN lookup | suggested City | the town rule above over `tags` and `postal_codes.office_names`, `district` |
| State picker | list of States | `indianStates.js` |
| City picker | towns of a State | active `tags` with `kind = city` and that `state` |
| Any form | State shown for a saved city | `tags.state` of `city_tag_id` |
| Profile readiness | "Add your PIN code" | `work_mode` is not remote and `pin_code` is empty |
| Job publish or Visible | PIN needed | `work_mode` is not remote; `pin_code` present, and city State checked against `postal_codes` when the PIN is known |
| HR job list | "PIN needed" mark | job is Visible, `work_mode` is not remote and `pin_code` is empty |
| CSV row | city | `city` cell matched on name or alias, narrowed by the `state` cell or the PIN's States; empty cell takes the town rule's suggestion |
| Add from JD | city and PIN | AI draft `city` matched as for CSV; new optional `pincode` field in the same AI call, kept only if known, found in the document text and agreeing with the city's State |
| Lists screen | use counts | `candidate_profiles.city_tag_id`, `profile_tags`, `opportunities.city_tag_id`, `opportunity_tags`, `employers.city_tag_id` |
| Lists screen | Not approved view | skills with `approved_at` empty, newest first |
| Skill suggestions for a candidate | list | skills on public jobs, plus their own, plus skills with `approved_at` set |
| Company search | who may match the real name | `canManageJobs(viewer)` |
| Policies page | data credit | fixed line naming both sources: PIN codes from the Department of Posts and towns from the Local Government Directory (Ministry of Panchayati Raj), each with the licence confirmed on its page at download |

**Key invariants**:
- A stored `pin_code` always comes with a city. When the PIN is in `postal_codes` at the time of writing, the city's State is one of its States.
- No write after this change leaves a job Visible, not remote and without a PIN (checked in the repository layer, like the city rule today).
- The PIN check compares States only, on purpose, because post office areas and town borders do not line up. A PIN for one city with another city of the same State passes.
- Tags are never deleted. A merge removes only duplicate join rows in `profile_tags` and `opportunity_tags`.
- A merge runs in one transaction, locks both tag rows, and bumps `version` on each changed profile and job so an open editor gets a conflict. Every write that sets tags first takes shared locks on those tag rows, in id order, before it touches the profile or job row, so a merge cannot slip between check and write. A merge and a save that still collide retry once.
- City merges stay inside one State, except from a city with no State.
- A State can be set only on a city that has none. A wrong State is fixed by merge.
- Rename keeps the slug, adds the old label to `search_aliases`, and refuses a name already active (for cities, in the same State).
- Merge keeps slugs and job addresses as they are, and adds the old label and aliases to the target.

**Security model**:
- PIN codes of candidates are personal data. Add `pinCode` to the `candidate_profile` list in `netlify/lib/marketplace/personalFields.js` so the activity log never stores its value. Never send it to the AI.
- `public_jobs` does not get a PIN column, so no guest or ordinary signed in query can read a job PIN (a PIN could point to a masked employer).
- The Lists screen and its endpoints need `canManageJobs`. It shows counts, never which candidates use an entry.
- Location endpoints need sign in. They read public data only.

**Configuration required**: none. Nothing calls an outside service while the site runs.

**Critical test scenarios** (each maps to an acceptance criterion):
- Happy path: a candidate types a PIN, accepts the State and City, saves, applies; verifies **AC-2**, **AC-4**
- Same town name in two States: both load, both pickable, CSV row without `state` or PIN fails; verifies **AC-1**, **AC-6**
- A PIN with two States; an unknown PIN warns and can be kept with a picked State and City; verifies **AC-2**, **AC-4**
- Load newer data after a rename and a merge: nothing comes back; verifies **AC-1**
- CSV row with a PIN and empty city, and a row whose PIN clashes with its city; a JD draft with a clashing PIN; verifies **AC-6**, **AC-7**
- A job already Visible without a PIN stays visible and shows the mark; verifies **AC-5**
- An old API body with `newCity` is refused and no tag appears; verifies **AC-3**
- Imported on site job without PIN: Visible on refused, accepted after the PIN is added; verifies **AC-5**, **AC-6**
- Guest and ordinary signed in answers never contain `pin_code`; verifies **AC-8**
- Merge with overlapping skills on one profile; merge that would duplicate a live job; profile save racing a merge; verifies **AC-11**
- Candidate typed skill hidden from others until approved; verifies **AC-12**
- Signed in non HR search for a masked company, with and without its legal suffix, finds nothing, HR finds it; verifies **AC-13**
- A caller without HR rights on every Lists endpoint; verifies **AC-9**

## Build plan

Thin slices end to end (your scope's Tracer Bullet approach).

1. Limit real company name search to HR in `server/db/signedInJobs.js`, with tests. Small and can ship alone. Satisfies **AC-13**
2. You approve or fetch the two government files. Add `indianStates.js`, `placeNames.js`, the schema migration (town code, skill approval backfill), the generator with its district corrections and the 220 city check, `cityOverrides.js` and the seed migrations, with load and reload tests. Satisfies **AC-1**
3. Candidate thread: location endpoints, state scoped city list, one shared location field (PIN, State, City) replacing `CityPicker`, profile rules, personal field list, HR applicant card. Satisfies **AC-2**, **AC-3**, **AC-4**, **AC-8**
4. HR job thread: job add and edit, publish and Visible rule, the "PIN needed" mark, the reload message for old pages, tag locks taken first on every write, error messages, PIN kept out of public views. Satisfies **AC-2**, **AC-3**, **AC-5**, **AC-8**
5. CSV columns, template and failure reasons; Add from JD city match and PIN. Satisfies **AC-3**, **AC-6**, **AC-7**
6. Lists screen: list, search, counts, rename, off and on, approve, add town, set State; approved skills in suggestions. Satisfies **AC-9**, **AC-10**, **AC-12**
7. Merge, with locking, conflicts and logging. Satisfies **AC-11**
8. Data credit on the Policies page, PIN named in the consent and terms text, checks that the kept behaviour still holds. Satisfies **AC-8**, **AC-14**

## Migration plan

**Strategy**: additive migrations, then backend and frontend in one deploy run. No feature switch.

**Phases**:
1. Slice 1 (search rule) ships on its own if you want it early.
2. Before the deploy, count the cities typed on the live site since build 0c9c911 and their uses (read only). Settle each in the same release, through `cityOverrides.js` or a merge on the Lists screen right after.
3. Back up (`/usr/local/sbin/yzi-backup`), then apply the new columns, `postal_codes` and the seed data.
4. Deploy backend, then frontend, in the same run.
5. HR opens Lists, No State view, and fixes any older city without a State.

**Rollback**: the changes only add columns, a table and rows, so the earlier build still runs. Redeploy it and leave the data. Its city lists show at most 500 entries, so switch back soon or switch the new towns off.

**Risks**: between backend and frontend deploy, an old page that sends a typed city is refused (keep both in one run). Official town names may read oddly until cleaned. A government download page may be down or ask for a human check, which only you can complete.

## Consequences

**Positive**:
- Locations are consistent, so matching and filters work on real places.
- HR can clean mistakes without database access.
- Hidden employer names can no longer be probed by ordinary accounts.

**Negative / tradeoffs**:
- Candidates and HR type one more field. Existing profiles that need a place stop being ready until the PIN is added.
- PIN fills the State surely and the City only sometimes. People in villages pick the nearest town.
- PIN and town data go stale; refreshing means downloading again and running the generator.
- CSV files with unlisted city names or PINs we do not know now fail those rows. HR can add such a job by hand.
- A mistyped PIN that we do not know can be saved after the warning.
- Signed in candidates can see a masked employer's name but cannot search for it.
- HR takes on list upkeep, including approving skills.

**Neutral**:
- Amends spec 0008 (AC-4 search keeps real names for HR only, instead of every verified account; AC-18 interview time) and spec 0009 (AC-7 no new cities; AC-9 limit 60).
- About 4,800 town rows and about 19,000 PINs are added.
- The build live today (0c9c911) rests on the assumption in spec 0010 (typed cities, search by name for every signed in person). It should be redone against this spec.

## Follow-up

- [ ] Approve or fetch the two government files before slice 2 (file name, source and size will be shown to you first).
- [ ] Approve the terms "Your profile" text, now naming the PIN code (you approved the current text on 5 Dec, the new wording needs your yes again).
- [ ] Fix the findings in [the 5 Dec review](../../reviews/2026-12-05-feat-sera-vapi-squad.md), separately from this spec. The Add from JD skill limit and label problem sits closest to this work.
- [ ] Consider adding the PIN requirement to Jira (YW has no ticket for it today). Nothing here contradicts YW 1 or YW 3.

## Rationale

Reasoning and options: see [rationale.md](./rationale.md).
