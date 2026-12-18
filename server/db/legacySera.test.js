// Spec 0006 call 7: the legacy Sera snapshot. Fake session files in a temp folder, PGlite for the
// database. Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createTestDb } from './testDb.js'
import { legacyPeople, markLegacyUsers, readSessions } from './legacySera.js'

const run = promisify(execFile)
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/mark-legacy-sera-users.mjs')
// The script runs as its own process (async, so the in process PGlite socket keeps answering).
const runScript = (args, env) =>
  run(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } }).then(
    (r) => ({ code: 0, out: r.stdout + r.stderr }),
    (e) => ({ code: e.code, out: (e.stdout ?? '') + (e.stderr ?? '') }),
  )

let t
let dir
before(async () => {
  // The script opens its own pool, so this database takes more than one connection.
  t = await createTestDb({ maxConnections: 4 })
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'legacy-sera-'))
})
after(async () => {
  await t?.close()
  await fs.rm(dir, { recursive: true, force: true })
})

test('distinct emails, lower case, first name kept, junk skipped', async () => {
  const files = {
    'a.json': { sessionId: 'a', email: ' Priya@Example.com ', firstName: '' },
    'b.json': { sessionId: 'b', email: 'priya@example.com', firstName: 'Priya' },
    'c.json': { sessionId: 'c', email: 'ravi@example.com', firstName: 'Ravi', phone: '+919800000000' },
    'd.json': { sessionId: 'd', email: 'not an email' },
    'notes.txt': 'ignored',
  }
  for (const [name, body] of Object.entries(files)) await fs.writeFile(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body))
  await fs.writeFile(path.join(dir, 'broken.json'), '{not json')

  const { sessions, unreadable } = await readSessions(dir)
  assert.equal(sessions.length, 4)
  assert.equal(unreadable, 1)
  assert.deepEqual(legacyPeople(sessions), [
    { email: 'priya@example.com', name: 'Priya' },
    { email: 'ravi@example.com', name: 'Ravi' },
  ])
  assert.deepEqual(await readSessions(path.join(dir, 'missing')), { sessions: [], unreadable: 0 })
})

test('inserts legacy users unverified, without phones, logs each, and a second run inserts nothing', async () => {
  // Someone who already signed in to the marketplace keeps their row as it is.
  await t.prisma.user.create({ data: { email: 'RAVI@example.com', name: 'Ravi K' } })
  const people = [
    { email: 'priya@example.com', name: 'Priya' },
    { email: 'ravi@example.com', name: 'Ravi' },
  ]
  assert.deepEqual(await markLegacyUsers(t.prisma, people), { inserted: 1, skipped: 1 })
  assert.deepEqual(await markLegacyUsers(t.prisma, people), { inserted: 0, skipped: 2 })

  const priya = await t.prisma.user.findUnique({ where: { email: 'priya@example.com' } })
  assert.equal(priya.legacySeraUser, true)
  assert.equal(priya.emailVerifiedAt, null)
  assert.equal(priya.phone, null)
  assert.equal(priya.name, 'Priya')
  const ravi = await t.prisma.user.findUnique({ where: { email: 'ravi@example.com' } })
  assert.equal(ravi.legacySeraUser, false)
  const log = await t.prisma.activityLog.findMany({ where: { entityId: priya.id } })
  assert.deepEqual(log.map((r) => [r.action, r.actorKind, r.reason]), [['created', 'system', 'legacy_sera_snapshot']])
})

test('the script: --dry-run prints counts only and writes nothing', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'legacy-cli-'))
  try {
    await fs.mkdir(path.join(dataDir, 'sessions'))
    await fs.writeFile(path.join(dataDir, 'sessions', 's1.json'), JSON.stringify({ email: 'dryrun.person@example.com', firstName: 'Dry' }))
    const before = await t.prisma.user.count()
    const { code, out } = await runScript(['--dry-run'], { SERA_DATA_DIR: dataDir, MARKETPLACE_DATABASE_URL: t.url })
    assert.equal(code, 0)
    assert.match(out, /sessions read: 1, unreadable: 0, distinct emails: 1/)
    assert.match(out, /dry run: nothing written/)
    assert.doesNotMatch(out, /dryrun\.person|example\.com|\bDry\b/)
    assert.equal(await t.prisma.user.count(), before)
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true })
  }
})

test('the script: a real run inserts, a second run inserts nothing, and no email is printed', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'legacy-cli-'))
  try {
    await fs.mkdir(path.join(dataDir, 'sessions'))
    await fs.writeFile(path.join(dataDir, 'sessions', 's1.json'), JSON.stringify({ email: 'cli.person@example.com', firstName: 'Cli' }))
    const first = await runScript([], { SERA_DATA_DIR: dataDir, MARKETPLACE_DATABASE_URL: t.url })
    assert.equal(first.code, 0, first.out)
    assert.match(first.out, /inserted: 1, already present: 0/)
    const second = await runScript([], { SERA_DATA_DIR: dataDir, MARKETPLACE_DATABASE_URL: t.url })
    assert.match(second.out, /inserted: 0, already present: 1/)
    for (const out of [first.out, second.out]) assert.doesNotMatch(out, /cli\.person|example\.com/)
    const row = await t.prisma.user.findUnique({ where: { email: 'cli.person@example.com' } })
    assert.equal(row.legacySeraUser, true)
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true })
  }
})

test('the script: with no database configured it fails without writing or printing an email', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'legacy-cli-'))
  try {
    await fs.mkdir(path.join(dataDir, 'sessions'))
    await fs.writeFile(path.join(dataDir, 'sessions', 's1.json'), JSON.stringify({ email: 'nodb.person@example.com' }))
    const { code, out } = await runScript([], { SERA_DATA_DIR: dataDir })
    assert.notEqual(code, 0)
    assert.doesNotMatch(out, /nodb\.person/)
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true })
  }
})
