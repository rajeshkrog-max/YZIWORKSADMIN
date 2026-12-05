// One time snapshot of existing Sera Interview users into the marketplace (spec 0006 call 7, slice 1 task 6).
// Run once on the server, right after the deploy that applies the marketplace_core migration:
//
//   cd /home/yzi/yzi-backend
//   sudo -u yzi env $(grep -E '^MARKETPLACE_DATABASE_URL=' .env) /opt/node/bin/node scripts/mark-legacy-sera-users.mjs --dry-run
//   sudo -u yzi env $(grep -E '^MARKETPLACE_DATABASE_URL=' .env) /opt/node/bin/node scripts/mark-legacy-sera-users.mjs
//
// --dry-run reads the sessions and prints only how many people it would consider; it writes nothing.
// Sessions are read from SERA_DATA_DIR/sessions (default server/data/sessions), read only.
// Safe to run again: it inserts only people with no user row yet. Prints counts only, never an email.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMarketplaceDb } from '../server/db/client.js'
import { legacyPeople, markLegacyUsers, readSessions } from '../server/db/legacySera.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = process.env.SERA_DATA_DIR || path.join(root, 'server', 'data')
const dryRun = process.argv.includes('--dry-run')

const { sessions, unreadable } = await readSessions(path.join(dataDir, 'sessions'))
const people = legacyPeople(sessions)
console.log(`sessions read: ${sessions.length}, unreadable: ${unreadable}, distinct emails: ${people.length}`)
if (dryRun) {
  console.log('dry run: nothing written')
  process.exit(0)
}

const db = createMarketplaceDb({ log: (line) => console.error(line) })
try {
  const prisma = await db.getClient()
  const { inserted, skipped } = await markLegacyUsers(prisma, people)
  console.log(`inserted: ${inserted}, already present: ${skipped}`)
} finally {
  await db.stop()
}
