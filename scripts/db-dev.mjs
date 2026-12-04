// Local marketplace database for development (spec 0005, slice 1 task 3). No Postgres install needed.
//
//   npm run db:dev
//
// Starts two PGlite databases served over the Postgres protocol on localhost:
//   - dev:    persistent, in .pglite/dev (gitignored), on port 54329
//   - shadow: in memory, on port 54330, the throwaway database `prisma migrate dev` diffs against
// Both get the extensions migrations may use (production creates them while provisioning, rule 8).
// It prints the variables to export in another terminal, then runs until Ctrl+C.
//
// The URLs use the `postgres` superuser, so local migrations and the local server are not limited by
// roles. Roles yzi_owner and yzi_app still exist in both databases, because migrations name them
// (spec 0006: the activity_log REVOKE fails loudly when yzi_app is missing). Permission rules are proven
// in `npm test` (server/db/testDb.js runs as yzi_app) and on the real server.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEV_PORT = Number(process.env.DB_DEV_PORT) || 54329
const SHADOW_PORT = DEV_PORT + 1
const EXTENSIONS_SQL = `CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'yzi_owner') THEN CREATE ROLE yzi_owner LOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'yzi_app') THEN CREATE ROLE yzi_app LOGIN; END IF;
END $$;`

async function serve(dataDir, port) {
  const db = await PGlite.create({ dataDir, extensions: { pg_trgm, citext } })
  await db.exec(EXTENSIONS_SQL)
  // Prisma Migrate opens more than one connection; PGlite queues their queries one at a time.
  const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port, maxConnections: 10 })
  await server.start()
  return { db, server }
}

await fs.mkdir(path.join(root, '.pglite'), { recursive: true })
const dev = await serve(path.join(root, '.pglite', 'dev'), DEV_PORT)
const shadow = await serve(undefined, SHADOW_PORT)

const devUrl = `postgresql://postgres@127.0.0.1:${DEV_PORT}/postgres`
const shadowUrl = `postgresql://postgres@127.0.0.1:${SHADOW_PORT}/postgres`
console.log(`Local marketplace database is running (PGlite, data in .pglite/dev).

In another terminal (Git Bash), you may export:
  export MARKETPLACE_DATABASE_URL='${devUrl}'
  export MARKETPLACE_MIGRATE_URL='${devUrl}'
  export SHADOW_DATABASE_URL='${shadowUrl}'

Then, for example:
  npx prisma migrate dev --name <change>   # author a migration after editing prisma/schema.prisma
  npx prisma migrate status
  npm run server                           # the backend, with marketplace routes on this database

Ctrl+C stops both databases.`)

async function stop() {
  await dev.server.stop().catch(() => {})
  await shadow.server.stop().catch(() => {})
  await dev.db.close().catch(() => {})
  await shadow.db.close().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
