# Marketplace data layer (server/db/)

## Overview

Repositories for the work marketplace on PostgreSQL through Prisma. `server/marketplace.js` and `server/marketplace/*Routes.js` read the request, call these, and send the answer. Rules that need no database live in [netlify/lib/marketplace/](../../netlify/lib/marketplace/). The browser reaches it all through `src/services/*`.

## Key files

| File | Owns |
|---|---|
| client.js | The database connection. Loads Prisma on first use, so a broken or missing database never stops the backend |
| viewer.js, users.js, admins.js | Who is asking, sign in records, admin and HR grants (owners come from `MARKETPLACE_OWNER_EMAILS`) |
| publicJobs.js, signedInJobs.js, publicTags.js | The job board for guests and signed in people, and the filter lists |
| jobs.js, jobImports.js, intake.js, hrManage.js, hrApplications.js | HR work: jobs, file import, AI draft from a job description, status moves and history, applicants |
| candidateProfile.js, resumes.js, applications.js, consents.js | Candidate profile, résumé (file in R2), applications, consents |
| status.js, versioned.js, activity.js, tags.js, errors.js | The shared rules below |
| tagLists.js | The HR Lists screen for skills: list with use counts, rename (old name kept as an alias), switch off and on, approve, merge. Cities wait for spec 0011's PIN and State data |
| dataCheck.js | Owner data check (spec 0020, AC-14): reads users, profiles, tags, jobs, employers and requirements in batches and lists rows that break a field rule, admin only, personal values never returned |
| testDb.js | One in process PGlite per test file |
| generated/ | Prisma client, not in git (`npm run db:generate`) |

## Commands

```bash
npm run db:dev        # local PGlite databases, prints the variables to export
npm run db:generate   # rebuild the Prisma client
npm test              # includes the repository and server tests, no Postgres install needed
```

Local sign in without Google: run `npm run dev` and set `SERA_ALLOW_MOCK_LOGIN=1`, `SITE_ORIGINS=http://localhost:5173`, `MARKETPLACE_SESSION_SECRET` and `MARKETPLACE_OWNER_EMAILS` for the backend. The repo `.env` may hold real service keys, so set fake ones in the shell for local checks.

## Conventions

- Guests read jobs only through the database view `public_jobs` (masked there). `publicJobs.js` never names the `opportunities` table or the real company name column.
- What a viewer may see is decided by `netlify/lib/marketplace/projections.js`. Load rows with the matching include from `includes.js`, a missing relation means deny.
- Every `/api/marketplace/hr/` path needs HR rights (401 without a session, 403 without rights). Writes need a same site Origin and the header `X-YZI-Client: web`.
- Status changes go through `status.js`. Updates to versioned records carry the version last read, a stale one answers 409.
- Every create, update and status change writes the activity log in the same transaction. Fields listed in `personalFields.js` are logged without values, so add new personal fields there.
- Tags are never deleted, only switched off.
- No `$queryRawUnsafe` or `$executeRawUnsafe` (lint fails). Logs carry error code and model only.
- Schema changes are new folders under `prisma/migrations/`. The deploy applies them as the owner role; the app runs as `yzi_app`.

## Gotchas

- The local PGlite socket server mixes up queries from parallel connections. For browser checks, run the backend with a one connection pool. Stop `db:dev` with Ctrl+C, a killed process can damage the database folder.

## Related specs

- [0005 data store](../../docs/specs/0005-marketplace-data-store/index.md), [0006 data model](../../docs/specs/0006-marketplace-data-model/index.md), [0007 HR jobs and visibility](../../docs/specs/0007-hr-jobs-visibility/index.md), [0008 candidate side](../../docs/specs/0008-candidate-side/index.md), [0009 intake and job management](../../docs/specs/0009-requirement-intake-job-management/index.md), [0011 PIN, State, City and lists](../../docs/specs/0011-pin-state-city-tag-lists/index.md) (accepted, not built yet), [0020 field validation](../../docs/specs/0020-field-validation-standard/index.md)
- [ops/postgres/RUNBOOK.md](../../ops/postgres/RUNBOOK.md) (server database)

_Drafted by /sync from the introducing change, worth a quick human pass._
