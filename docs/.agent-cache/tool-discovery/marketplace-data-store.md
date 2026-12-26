# Tool discovery: PostgreSQL, Prisma 7, pgvector, PostGIS, pgBackRest, PGlite

Date: 2026-11-27. Read-only discovery. Nothing was installed.

## Installed skills

- `npx skills list` reports "No project skills found" (global listing not checked).
- No `.claude/skills`, `.agents/skills` or `skills` folder in the project.
- Neon skills (neon:*) are installed and excluded here, as requested.

## Agent Skills

### PostgreSQL

| Name | Install | What it gives | Official or community | Confirmed on |
|---|---|---|---|---|
| supabase-postgres-best-practices | `npx skills add supabase/agent-skills@supabase-postgres-best-practices` | General Postgres best practices (not Supabase-only content in the listing) | Vendor repo (Supabase), 500.1K installs | https://skills.sh/supabase/agent-skills/supabase-postgres-best-practices |
| design-postgres-tables | `npx skills add timescale/pg-aiguide --skill design-postgres-tables` | Table design: types, constraints, indexes, JSONB, partitioning | Vendor repo (Timescale) | `skills add timescale/pg-aiguide --list` shows it |
| postgres (planetscale) | `npx skills add planetscale/database-skills@postgres` | General Postgres guidance | Vendor repo (PlanetScale), 8.8K installs | https://skills.sh/planetscale/database-skills/postgres (found via find, not list-checked) |
| postgresql-optimization | `npx skills add github/awesome-copilot@postgresql-optimization` | Query and schema optimization | Community collection (GitHub), 17.4K installs | https://skills.sh/github/awesome-copilot/postgresql-optimization (found via find, not list-checked) |

### Prisma ORM 7

Source repo `prisma/skills` (official Prisma). `--list` shows 11 skills; the ones relevant to Prisma 7 are:

| Name | Install | What it gives | Confirmed on |
|---|---|---|---|
| prisma-cli | `npx skills add prisma/skills --skill prisma-cli` | Prisma 7 CLI reference: init, generate, migrate, db, dev, studio, mcp | https://skills.sh/prisma/skills/prisma-cli |
| prisma-client-api | `npx skills add prisma/skills --skill prisma-client-api` | Client queries, filters, `$transaction` | https://skills.sh/prisma/skills/prisma-client-api |
| prisma-upgrade-v7 | `npx skills add prisma/skills --skill prisma-upgrade-v7` | Upgrade path to Prisma 7 | https://skills.sh/prisma/skills/prisma-upgrade-v7 |
| prisma-driver-adapter-implementation | `npx skills add prisma/skills --skill prisma-driver-adapter-implementation` | Driver adapters | https://skills.sh/prisma/skills/prisma-driver-adapter-implementation |
| prisma-database-setup | `npx skills add prisma/skills --skill prisma-database-setup` | Database setup | https://skills.sh/prisma/skills/prisma-database-setup |

Not relevant for a self hosted database: `prisma-postgres`, `prisma-postgres-setup`, `prisma-postgres-upgrade` (Prisma's hosted Postgres product), `prisma-compute`, `prisma-mongodb-upgrade`.

### pgvector

| Name | Install | What it gives | Official or community | Confirmed on |
|---|---|---|---|---|
| pgvector-semantic-search | `npx skills add timescale/pg-aiguide --skill pgvector-semantic-search` | Vector search with pgvector | Vendor repo (Timescale), 1.1K installs | https://skills.sh/timescale/pg-aiguide/pgvector-semantic-search (found via find, not list-checked) |

Smaller community alternatives (under 50 installs each, not checked in depth): `itechmeat/llm-code@pgvector`, `constructive-io/constructive-skills@pgvector-setup`.

### PostGIS

| Name | Install | What it gives | Official or community | Confirmed on |
|---|---|---|---|---|
| postgis | `npx skills add postgis/postgis --skill postgis` | PostGIS SQL tips: geometry, geography, SRIDs, spatial indexes | Official (PostGIS project repo), 330 installs | `skills add postgis/postgis --list` shows it; https://skills.sh/postgis/postgis/postgis |
| design-postgis-tables | `npx skills add timescale/pg-aiguide --skill design-postgis-tables` | Spatial table design | Vendor repo (Timescale), 409 installs | https://skills.sh/timescale/pg-aiguide/design-postgis-tables (found via find) |

### pgBackRest

Nothing credible. The only hits were general backup skills (FairDB Backup Manager, which has tessl.io review errors; low install counts). Not recommended.

### PGlite

| Name | Install | What it gives | Official or community | Confirmed on |
|---|---|---|---|---|
| pglite | `npx skills add oakoss/agent-skills@pglite` | PGlite usage | Community, 157 installs | https://skills.sh/oakoss/agent-skills/pglite (found via find, not list-checked; contents not reviewed) |

## MCP servers

### PostgreSQL

- **crystaldba/postgres-mcp** (community, Crystal DBA, MIT). Install: `pipx install postgres-mcp` (or `uv pip install postgres-mcp`, or `docker pull crystaldba/postgres-mcp`). Tools: schema exploration, `execute_sql`, `explain_query`, `get_top_queries`, index advice, health checks. **Can write** in default mode; add `--access-mode=restricted` for read-only transactions with a time limit. Confirmed on https://github.com/crystaldba/postgres-mcp
- **@modelcontextprotocol/server-postgres** (reference implementation, Anthropic/MCP org). **Do not use.** Repo was archived by its owner on 2025-05-29 and is read-only. Its single query tool runs in a READ ONLY transaction. One source claims the read-only protection can be bypassed with multi-statement injection; this is unverified. Confirmed on https://github.com/modelcontextprotocol/servers-archived/tree/main/src/postgres
- No official PostgreSQL project MCP server was found.

### Prisma

- **Prisma's local MCP server** (official, from the Prisma CLI): `npx -y prisma mcp`, configured as `"command": "npx", "args": ["-y", "prisma", "mcp"]`. Per the Prisma docs, this is part of the CLI from 6.6 to 7.x (not in Prisma 8). Includes `migrate-status` and `migrate-dev` (**migrate-dev writes** to the database). Sources: https://docs.prisma.io/docs/cli/mcp and https://github.com/prisma/mcp (the repo is archived; the README is the reference).
- **Prisma hosted MCP** (official): `https://mcp.prisma.io/mcp`, added with `claude mcp add --transport http prisma https://mcp.prisma.io/mcp`. Manages Prisma Postgres and Prisma Compute apps, not a self hosted database. Sign in with a Prisma account. Source: https://docs.prisma.io/docs/ai/tools/mcp-server

### pgvector, PostGIS, pgBackRest

No credible MCP server found.

### PGlite

- No PGlite-specific MCP server found.
- Official `@electric-sql/pglite-socket` exposes PGlite over the Postgres wire protocol (https://pglite.dev/docs/pglite-socket). A generic Postgres MCP server might connect to it. This is an inference and was not tested.
