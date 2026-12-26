// Test database (spec 0005, AC-11): one in process PGlite per test file, served over a real
// Postgres socket by pglite-socket on a free port, reached through the same `@prisma/adapter-pg`
// as production. No Postgres install, no network. Dev dependencies only: never imported at run time.
//
// Rule 10: the pool has one connection. Never run a query outside an interactive `$transaction`
// while that transaction is open, or the test waits forever.
//
// A statement that fails OUTSIDE a transaction makes pglite-socket close that connection, so the next
// query fails once with ConnectionClosed (P1017 / P2010) before the pool reconnects. Inside a
// `$transaction` a failure leaves the connection as it was (checked 29 Nov 2026, pglite-socket 0.3).
// Real Postgres has no such quirk. In tests, run any statement that is meant to fail inside a transaction.
//
// Roles (spec 0006, slice 1 task 1): the same two roles as production. Migrations run under
// `SET ROLE yzi_owner`, so yzi_app gets its rights from the provisioning default privileges exactly as on
// the server, and every test then runs as `yzi_app`, the role the backend uses. PGlite has one backend
// shared by every socket connection, so the role is a property of the whole database: `asSuperuser`
// switches it for a moment (setup or drills only) and switches back.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/client.ts'

// What ops/postgres/provision.sh does for roles and privileges, on PGlite's built in `postgres` database.
export const ROLES_SQL = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'yzi_owner') THEN CREATE ROLE yzi_owner LOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'yzi_app') THEN CREATE ROLE yzi_app LOGIN; END IF;
END $$;
GRANT CREATE ON DATABASE postgres TO yzi_owner;
ALTER SCHEMA public OWNER TO yzi_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO yzi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO yzi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE yzi_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO yzi_app;
`

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../prisma/migrations')

/** Every migration.sql under prisma/migrations, in name (timestamp) order. */
export async function migrationFiles() {
  const entries = await fs.readdir(MIGRATIONS_DIR, { withFileTypes: true })
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .map((name) => path.join(MIGRATIONS_DIR, name, 'migration.sql'))
}

/**
 * A fresh database with every migration applied.
 * `maxConnections` is the socket's limit; raise it only when a second pool (a spawned server) connects.
 */
export async function createTestDb({ maxConnections = 1, seededCities = false, seededSkills = false, seededLocations = false } = {}) {
  const pglite = await PGlite.create({ extensions: { pg_trgm, citext } })
  // Production creates extensions while provisioning, never in a migration (rule 8). Same here.
  await pglite.exec('CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;')
  await pglite.exec(ROLES_SQL)
  await pglite.exec('SET ROLE yzi_owner')
  const skipSeeds = seededLocations ? [] : ['20261226000100_seed_urban_localbodies', '20261226000200_seed_postal_codes']
  for (const file of await migrationFiles()) {
    if (skipSeeds.some((dir) => file.includes(dir))) continue
    await pglite.exec(await fs.readFile(file, 'utf8'))
  }
  // Tests make their own city fixtures; the spec 0010 city seed is checked on its own (seededCities: true).
  if (!seededCities && !seededLocations) await pglite.exec("DELETE FROM tags WHERE kind = 'city'")
  // Same for the spec 0013 starter skills: tests make their own, and the starter list is checked on its own (seededSkills: true).
  if (!seededSkills) await pglite.exec("DELETE FROM tags WHERE kind = 'skill'")
  await pglite.exec('SET ROLE yzi_app')

  let socket = new PGLiteSocketServer({ db: pglite, host: '127.0.0.1', port: 0, maxConnections })
  await socket.start()
  const port = Number(socket.getServerConn().split(':').pop())
  const url = `postgresql://postgres@127.0.0.1:${port}/postgres`

  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 2000 })
  pool.on('error', () => {}) // the socket stop drills drop idle connections on purpose
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool), log: ['warn', 'error'] })

  return {
    pglite,
    prisma,
    url,
    port,
    /**
     * Run `fn(pglite)` as the `postgres` superuser, then go back to `yzi_app`. Only while no query of the
     * app's pool is in flight (setup, or a drill that breaks a grant on purpose).
     */
    async asSuperuser(fn) {
      await pglite.exec('RESET ROLE')
      try {
        return await fn(pglite)
      } finally {
        await pglite.exec('SET ROLE yzi_app')
      }
    },
    /** Close the socket, as if Postgres had stopped. The data stays in memory. */
    async stopSocket() {
      await socket?.stop()
      socket = null
    },
    /** Serve the same database again on the same port, as if Postgres had come back. */
    async startSocket() {
      if (socket) return
      socket = new PGLiteSocketServer({ db: pglite, host: '127.0.0.1', port, maxConnections })
      await socket.start()
    },
    async close() {
      await prisma.$disconnect().catch(() => {})
      await pool.end().catch(() => {})
      await socket?.stop().catch(() => {})
      await pglite.close().catch(() => {})
    },
  }
}

/**
 * Tests only (spec 0008): give a user what applying needs besides the age rule, written straight to the
 * database so older tests keep testing what they were written for. A name if missing, a remote work
 * mode, one wanted engagement type, and the current profile consent. The age rule is left to the test.
 */
export async function makeReady(prisma, userId) {
  const { PROFILE_CONSENT_VERSION } = await import('../../netlify/lib/marketplace/consentText.js')
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { candidateProfile: true } })
  if (!String(user.name ?? '').trim()) await prisma.user.update({ where: { id: userId }, data: { name: 'Test Candidate' } })
  const profile = user.candidateProfile
    ? await prisma.candidateProfile.update({ where: { id: user.candidateProfile.id }, data: { workMode: 'remote' } })
    : await prisma.candidateProfile.create({ data: { userId, workMode: 'remote' } })
  const type = await prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true }, orderBy: { slug: 'asc' } })
  await prisma.profileTag.upsert({ where: { profileId_tagId: { profileId: profile.id, tagId: type.id } }, create: { profileId: profile.id, tagId: type.id }, update: {} })
  await prisma.consent.updateMany({ where: { userId, purpose: 'profile_processing', withdrawnAt: null, NOT: { policyVersion: PROFILE_CONSENT_VERSION } }, data: { withdrawnAt: new Date() } })
  const current = await prisma.consent.findFirst({ where: { userId, purpose: 'profile_processing', withdrawnAt: null } })
  if (!current) await prisma.consent.create({ data: { userId, purpose: 'profile_processing', policyVersion: PROFILE_CONSENT_VERSION } })
  return profile
}
