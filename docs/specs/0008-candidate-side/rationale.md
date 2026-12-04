# 0008. Candidate side: decision record

## Context

Spec 0007 put real jobs online with sign in and a quick apply. The 23 Nov plan's Phase 1 also asks for candidate registration and profile editing, work preferences across the ten engagement types, search and filters, relevant opportunities, and a candidate dashboard with applications and statuses, by 30 Nov. The plan names no navigation items, profile fields or filters, so those were set with the owner on 30 Nov.

Spec 0006 already designed every table this needs (profiles, profile tags, consents, files, applications, the state machine and the audit log) and the projection rules (who sees what). What was open: which profile fields go first, whether applying needs a profile, the consent purposes and withdrawal effect, how search reads masked data, how matching ranks, where matches show, and how statuses reach the candidate when HR had no way to set them.

Forces: candidate data is personal and under India's DPDP Act 2023; masked companies must never leak through search (Jira YW-3); the team is small and the deadline is today, so nothing new to operate; HR wants usable applicant details.

## Options considered

### Option 1: Quick apply stays, profile optional, client side filtering

Keep spec 0007's apply form; the profile is an optional extra page; filters run in the browser over loaded jobs.

**Pros**: least work; no extra step before applying.
**Cons**: HR gets name and phone only; filters miss jobs not yet loaded and cannot be shared as links; matching has no preferences to work from.

### Option 2: One profile, server side search, rule based matching (chosen)

The profile is the gate to apply, with a short ready rule; search runs as SQL filters on the existing view and projection paths; matching is a small explainable rule computed at read time.

**Pros**: one source of candidate truth for HR, matching and My Work; masking stays in the database; nothing new to run.
**Cons**: one more step before the first application; two search paths to keep in step.

### Option 3: A search service and scored matching

Add a search engine (Meilisearch or Postgres full text with weights) and score every job for every candidate.

**Pros**: typo tolerance, facets and relevance tuning out of the box.
**Cons**: a new service to run and keep in sync, masking would have to be rebuilt in its index, and scores are harder to explain than "Matches: part time, Pune".

## Rationale

Option 2 fits the forces: the owner chose profile first so HR gets real details, and the plan's "relevant opportunities" needs stored preferences anyway. Keeping guest search on the `public_jobs` view means spec 0007's masking guarantee holds for search with no new code path that could leak a name. Launch volume is hundreds of jobs, so SQL filters and a read time rule are fast without an index or a service; trigram search was picked over full text because job titles are short, often typed with typos, and sometimes in Hinglish. Rules over scores because the owner wants reasons people understand, and the plan says manual matching is fine at launch.

Consent: two separate purposes, one required, because DPDP expects purpose specific consent and sharing with employers is a different use from matching. Withdrawal hides rather than deletes, because deletion is already a separate erasure request in spec 0006 and HR must keep the history of past applications.

The status menu was added because My Work promising "status as admins set it" is empty without it; one state machine move (`shortlisted → interviewing`) lets YZI interview directly before employer features exist.
