# 0011. Reasoning and options

## Context

> ⚠️ Premise note: a PIN code gives the State and district surely, but not the town. Post office areas and town borders do not line up. So State can fill itself, while City is a good guess that the person must be able to change.

Specs 0007 to 0009 assumed cities already existed. On the live site none did, so on 5 Dec spec 0010 was recorded as an assumption during the build: about 220 cities seeded, and any missing city typed freely by HR or a candidate. Free typing lets spelling variants and made up places into a list that filters and matching depend on, and nothing lets HR tidy it: switching a tag off exists in code with no screen, and merging does not exist.

When you reviewed the assumption you asked for location entry based on PIN code, State and City, as other Indian sites do; the full government town list; a PIN for on site and hybrid work; an HR screen for the lists; and real employer name search for HR only. The other choices in spec 0010 (skills, interview time, intake limit, small fixes) you kept.

Candidate PIN codes are personal data under India's data protection law, so consent wording and log handling matter. Jira tickets YW 1 (CSV import) and YW 3 (visibility and masking) govern import and what each viewer sees; neither speaks of PIN codes, new cities or search by name.

## Options considered

### Option 1: Keep typed cities (what is live)

A seeded list of larger cities, plus any city typed on a form.

**Pros**:
- Already built and live.
- Nobody is ever blocked by a missing place.

**Cons**:
- Duplicates and misspellings grow with use.
- No PIN, so the place of work stays coarse.

### Option 2: PIN, State and City on our own copy of government data

The India Post PIN directory and the government town list loaded into our database, with an HR screen to fix and merge (basis: reference data kept locally; a fixed location list as large job sites use).

**Pros**:
- No cost, no outside call while someone fills a form, no PIN sent to anyone.
- Clean, consistent places, and a way to repair them.

**Cons**:
- Official names need cleaning, and the data goes stale.
- More to build: data load, new fields, a new screen, merge.

### Option 3: An outside places or PIN service at run time

Ask a paid places service or a free public PIN website each time someone types.

**Pros**:
- Always current, little data to hold.
- Good name search from the paid services.

**Cons**:
- Cost or no uptime promise; the form fails when the service does.
- Every candidate PIN leaves our server.
- City ids would depend on a vendor.

### Option 4: PIN only, work out the city silently

**Pros**:
- One field to type.

**Cons**:
- The town would often be wrong or empty, and the person could not see or fix it.

### Option 5: Districts as the city list

Use the districts already inside the PIN directory (a few hundred places) as the cities.

**Pros**:
- One data file, no town name cleaning, no town rule, no split city bodies.

**Cons**:
- A district is not the town people name, and you asked for the full town list. Kept here as the fallback if the town list proves too messy to clean.

## Rationale

The product runs on one small server with a small team, and the list is the base for filters and matching. Our own copy of public data costs nothing to operate and cannot go down on its own. Because the PIN cannot name the town reliably, the design lets it fill what it knows and leaves City visible and editable. Removing free typing keeps the list clean; the HR "add a missing town" action is the way out when the official list lacks a place. This action and the PIN rule for the "any" work mode (it includes on site work, so it follows the current city rule) are my picks, not your answers.

A cross check on another model raised 13 open choices, and you accepted the recommended answer for each. The one worth remembering: a new PIN missing from our copy is accepted after a warning, rather than waiting for HR to add it, so nobody is stuck. CSV rows still fail on an unknown PIN because nobody is there to answer a warning.

Limiting name search to HR is your call. Jira YW 3 requires that signed in people see the real name, which stays true; it asks nothing about search.

## References

**Project sources** (verifiable, in this repo):
- Specs 0006, 0007, 0008, 0009 and 0010; `server/db/tags.js`, `server/db/publicTags.js`, `server/db/jobs.js`, `netlify/lib/marketplace/jobImport.js`
- `AGENTS.md` (candidate data is personal; verify provider facts before relying on them)

**Practices & standards**:
- Reference data kept locally and refreshed on purpose
- Merge with redirect to the surviving entry instead of delete
- Additive database migrations for a running system

**Links** (web verified during the design conversation, for a human to follow):
- LinkedIn job posting field schema: https://learn.microsoft.com/en-us/linkedin/talent/premium-job-posting/job-posting-field-schema
- LinkedIn on keeping its skills list: https://engineering.linkedin.com/blog/2023/Building-maintaining-the-skills-taxonomy-that-powers-LinkedIns-Skills-Graph
- All India Pincode Directory: https://www.data.gov.in/resource/all-india-pincode-directory-till-last-month
- Local Government Directory downloads: https://lgdirectory.gov.in/downloadDirectory.do
- Local Government Directory local bodies: https://www.data.gov.in/resource/local-government-directory-lgd-local-bodies
- Baymard on filling city and state from a postal code: https://baymard.com/blog/zip-code-auto-detection

The licence and current file layout of the two government files should be confirmed on their pages when they are downloaded.
