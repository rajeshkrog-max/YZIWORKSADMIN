# Marketplace data store research (as of 2026-11-27)

Budget used: 10 page fetches, 6 web searches. Items marked "not confirmed" were not verified from a primary source in this session.

## 1. PostgreSQL

- Current major: PostgreSQL 19, first released 2026-11-19. Supported majors: 18 (latest minor 18.7, first released 2025-09-25), 17 (17.12), 16 (16.16), 15 (15.20, EOL 2027-11-11).
  Source: https://www.postgresql.org/support/versioning/ (fetched)
- Official PGDG apt repo and Ubuntu 24.04: the noble suite (`noble-pgdg`) exists. Search snippets show PG 19 packages for noble, but only as beta builds (19~beta1/2/3). A GA 19 package for noble is not confirmed. PG 18 is the safe choice for production until PG 19 GA packages are confirmed.
  Sources: https://wiki.postgresql.org/wiki/Apt (apt.postgresql.org redirects here, not fetched in full), https://postgresql.org/download/linux/ubuntu/ (search result, not fetched), https://ftp.postgresql.org/pub/repos/apt/dists/noble-pgdg-snapshot/19/ (search result)

## 2. Backup and PITR to S3-compatible storage

- pgBackRest: latest v2.60.1, released 2026-11-16. Says repositories can live in "S3, Azure, and GCS compatible object stores". Explicit Cloudflare R2 or custom-endpoint documentation: not confirmed (user guide not fetched).
  Source: https://pgbackrest.org/ (fetched)
- WAL-G: latest v3.0.10 (marked Latest on the release page; the year is not shown on the page). Release notes mention "S3-compatible storage" and retry/timeout settings. Explicit Cloudflare R2 documentation: not confirmed.
  Source: https://github.com/wal-g/wal-g/releases/latest (fetched)

## 3. Node Postgres drivers

- `pg` (node-postgres): 8.23.1. Long-standing, pure JavaScript with an optional libpq binding, same API. Mature.
  Source: https://registry.npmjs.org/pg/latest (fetched)
- `postgres` (postgres.js): 4.1.1. Described as "fastest full featured PostgreSQL client for Node.js, Bun and Cloudflare Workers". Newer major line; maturity beyond the description not confirmed.
  Source: https://registry.npmjs.org/postgres/latest (fetched)

## 4. Query layers

- Drizzle ORM: NOT stable. The current v1 line is v1.0.0-rc.6 (2026-11-20), after rc.5 (2026-10-21), rc.4 (2026-06-27) and beta.2 (2025-02-12). The page does not confirm drizzle-kit migration details beyond release notes (rc.5 added incremental PostgreSQL snapshots; rc.6 has breaking changes to migrations and codecs). Source: https://orm.drizzle.team/docs/latest-releases (fetched)
- Kysely: latest is probably 0.29.4, and 0.29.5 may also exist. Search results disagree, so the exact latest is not confirmed. Migrations: Kysely ships a built-in Migrator (from prior knowledge, not re-verified this session). Sources: https://socket.dev/npm/package/kysely (search result), https://github.com/kysely-org/kysely-ctl/releases (search result)
- Prisma ORM: v7.0.0 released 2025-11-19. The Rust query engine was removed and replaced with a TypeScript query compiler (runs as WASM). Driver adapters are now required. v7.4.0 added a caching layer. Latest version as of today: not confirmed. Migrations: `prisma migrate` (not re-verified). Sources: https://www.prisma.io/blog/announcing-prisma-orm-7-0-0 and https://www.prisma.io/changelog/2025-11-19 (search results, not fetched)

## 5. PGlite

- Version: not confirmed (npm page not fetched).
- Offline tests: PGlite is an in-process Postgres (WASM), which suits node --test. Not confirmed from the docs fetched here.
- Drizzle and Kysely drivers for PGlite: not confirmed.
- Extensions: pgvector and PostGIS are both external packages, not bundled. Install `@electric-sql/pglite-pgvector` and `@electric-sql/pglite-postgis` (PostGIS bundle about 18.8 MB). Core bundle includes 33 contrib modules (e.g., pg_trgm, earthdistance, cube, citext, pgcrypto).
  Source: https://pglite.dev/extensions/ (fetched)

## 6. node:sqlite and Litestream

- node:sqlite: the fetched docs page (which appears to be a newer Node line, not confirmed as Node 24) says "Stability: 1.2 - Release candidate" and notes "v25.7.0: SQLite is now a release candidate". Node 24 docs stability: not confirmed. The page does not mention an ExperimentalWarning; whether Node 24 prints one: not confirmed. Source: https://nodejs.org/api/sqlite.html (fetched; text beyond char 100000 not read)
- Litestream: latest line is v0.5.x (labeled "Latest" with no release date). Cloudflare R2 support: not confirmed on the home page; the supported-backends guide was not fetched. Source: https://litestream.io/ (fetched)

## 7. Managed Postgres in Mumbai (ap-south-1)

- Neon: no Mumbai region found in the region docs snippets (Singapore, Sydney and São Paulo are listed). Community requests for ap-south-1 exist with no confirmed plan. Treat as not offered, but not fully confirmed. Sources: https://neon.com/docs/introduction/regions (search result, not fetched)
- Supabase: Mumbai is listed as ap-south-1 and the primary database stays in the region you pick. Smallest paid tier price and PITR: not confirmed. Source: https://supabase.com/regions (search result, not fetched)
- AWS RDS for PostgreSQL: Mumbai is available. A Bytebase table lists db.t4g.micro in Mumbai at about $15/month, but the column meaning is unlabeled and unverified. PITR backup-storage price in Mumbai: not confirmed. Sources: https://aws.amazon.com/rds/postgresql/pricing/ (search result, not fetched), https://www.bytebase.com/dbcost/rds/instance/db.t4g.micro/ (search result, not authoritative)
- Starting monthly price for the smallest paid tier with PITR: not confirmed for any of the three providers.
