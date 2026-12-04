// Vault Worker run against in memory fake R2 buckets (spec 0005, slice 4; AC-5, AC-12). Offline, npm test.
// The fakes follow the R2 binding contract the Worker relies on: sorted list with prefix, delimiter,
// startAfter and cursor; head and get return null when absent; put needs a stream of known length and, with
// onlyIf If-None-Match: *, returns null instead of overwriting; a locked prefix refuses an overwrite.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runVault } from './worker.js'
import { ARCHIVE_PREFIX, BACKUP_PREFIX, INFO_KEYS, STATUS_KEY } from './plan.js'

class FixedLengthStream {
  constructor(length) {
    const ts = new TransformStream()
    this.readable = ts.readable
    this.readable.knownLength = length
    this.writable = ts.writable
  }
}

class FakeBucket {
  constructor({ locked = [], failPut = new Set() } = {}) {
    this.objects = new Map()
    this.locked = locked
    this.failPut = failPut
    this.calls = 0
    this.cancelled = 0
  }
  seed(key, size, uploaded = new Date('2026-11-27T16:55:17Z')) {
    this.objects.set(key, { bytes: new Uint8Array(size).fill(7), uploaded, customMetadata: {}, etag: `e${size}` })
  }
  meta(key, o) {
    return { key, size: o.bytes.length, uploaded: o.uploaded, etag: o.etag, customMetadata: o.customMetadata, httpMetadata: {} }
  }
  async list({ prefix = '', delimiter, startAfter, cursor, limit = 1000 }) {
    this.calls++
    const all = [...this.objects.keys()].filter((k) => k.startsWith(prefix) && (!startAfter || k > startAfter)).sort()
    const objects = []
    const prefixes = new Set()
    for (const k of all) {
      const rest = k.slice(prefix.length)
      if (delimiter && rest.includes(delimiter)) prefixes.add(prefix + rest.slice(0, rest.indexOf(delimiter) + 1))
      else objects.push(k)
    }
    const start = cursor ? Number(cursor) : 0
    const page = objects.slice(start, start + limit)
    const truncated = start + limit < objects.length
    return {
      objects: page.map((k) => this.meta(k, this.objects.get(k))),
      delimitedPrefixes: start === 0 ? [...prefixes].sort() : [],
      truncated,
      ...(truncated ? { cursor: String(start + limit) } : {}),
    }
  }
  async head(key) {
    this.calls++
    const o = this.objects.get(key)
    return o ? this.meta(key, o) : null
  }
  async get(key) {
    this.calls++
    const o = this.objects.get(key)
    if (!o) return null
    const bytes = o.bytes
    const bucket = this
    let at = 0
    return {
      ...this.meta(key, o),
      // Pulled on demand in 10 byte chunks, like a network body, so a refused put can be seen cancelling it.
      body: new ReadableStream({
        pull(c) { if (at >= bytes.length) c.close(); else { c.enqueue(bytes.slice(at, at + 10)); at += 10 } },
        cancel() { bucket.cancelled++ },
      }, { highWaterMark: 0 }),
      text: async () => new TextDecoder().decode(bytes),
    }
  }
  async put(key, value, options = {}) {
    this.calls++
    if (this.failPut.has(key)) throw new Error('simulated R2 failure')
    if (value instanceof ReadableStream && value.knownLength === undefined) throw new TypeError('stream length unknown')
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(await new Response(value).arrayBuffer())
    const exists = this.objects.has(key)
    if (exists && this.locked.some((p) => key.startsWith(p))) throw new Error('ObjectLockedByBucketPolicy')
    if (exists && options.onlyIf?.get?.('If-None-Match') === '*') return null
    this.objects.set(key, { bytes, uploaded: new Date(), customMetadata: options.customMetadata ?? {}, etag: 'x' })
    return this.meta(key, this.objects.get(key))
  }
}

const DIR = `${ARCHIVE_PREFIX}18-1/0000000100000000/`
const walKey = (n) => `${DIR}${n.toString(16).toUpperCase().padStart(24, '0')}-${'b'.repeat(40)}.zst`
const FULL = '20261127-160438F'
const DIFF = '20261127-160438F_20261127-165504D'
const NOW = Date.parse('2026-11-27T17:00:00Z')
const VAULT_LOCKS = [`${BACKUP_PREFIX}2`, `${ARCHIVE_PREFIX}18-`, 'history/']

function setup() {
  const SRC = new FakeBucket({ locked: [`${ARCHIVE_PREFIX}18-`] })
  const DST = new FakeBucket({ locked: VAULT_LOCKS })
  for (let i = 1; i <= 5; i++) SRC.seed(walKey(i), 100)
  SRC.seed(`${DIR}000000010000000000000002.00000028.backup`, 40)
  SRC.seed(`${ARCHIVE_PREFIX}18-lock-probe.txt`, 12)
  for (const k of INFO_KEYS) SRC.seed(k, 30)
  for (let i = 0; i < 7; i++) SRC.seed(`${BACKUP_PREFIX}${FULL}/pg_data/base/5/${16384 + i}.zst`, 50)
  SRC.seed(`${BACKUP_PREFIX}${FULL}/backup.manifest.copy`, 60)
  SRC.seed(`${BACKUP_PREFIX}${FULL}/backup.manifest`, 60)
  SRC.seed(`${BACKUP_PREFIX}${DIFF}/pg_data/base/5/16384.zst`, 50) // a differential still running
  SRC.seed(`${BACKUP_PREFIX}${DIFF}/backup.manifest.copy`, 55)
  SRC.seed(`${BACKUP_PREFIX}backup.history/2026/${FULL}.manifest.gz`, 20)
  // A large call budget, so each scenario fits one run; the Free budget has its own tests below.
  return { SRC, DST, env: { SRC, DST, MAX_OPS: '1000', ARCHIVE_IDS: '18-1', SKIP_LABELS: '' } }
}
const run = (env, now = NOW) => runVault(env, { clock: () => now, FixedLengthStream })
// One run, returning its status and the R2 calls it really made on both buckets.
async function counted(env, now) {
  const before = env.SRC.calls + env.DST.calls
  const s = await run(env, now)
  return { s, calls: env.SRC.calls + env.DST.calls - before }
}
const status = async (SRC) => JSON.parse(await (await SRC.get(STATUS_KEY)).text())

test('first run fills an empty vault: WAL, the finished folder with its manifest, info and history', async () => {
  const { SRC, DST, env } = setup()
  const s = await run(env)
  assert.equal(s.ok, true, JSON.stringify(s))
  for (let i = 1; i <= 5; i++) assert.ok(DST.objects.has(walKey(i)))
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`))
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest.copy`))
  assert.ok(![...DST.objects.keys()].some((k) => k.includes(DIFF)), 'unfinished folder held back')
  assert.deepEqual(s.heldBack, [DIFF])
  assert.ok(![...DST.objects.keys()].some((k) => k.includes('backup.history') || k.includes('lock-probe')))
  for (const k of INFO_KEYS) {
    assert.ok(DST.objects.has(k))
    assert.ok(DST.objects.has(`history/20261127/${k}`))
  }
  assert.equal(s.copied, 5 + 1 + 9 + 4 + 4)
  assert.equal(s.backlogWal, 0)
  assert.equal(s.lastSuccessAt, s.lastRunAt)
  assert.deepEqual(await status(SRC), s)
  assert.deepEqual(await status(DST), s, 'the vault holds its own copy, which the server cannot forge')
})

test('a second run copies nothing new, and the finished differential follows once its manifest lands', async () => {
  const { SRC, DST, env } = setup()
  await run(env)
  const again = await run(env, NOW + 15 * 60_000)
  assert.equal(again.copied, 0)
  assert.equal(again.ok, true)
  SRC.seed(`${BACKUP_PREFIX}${DIFF}/backup.manifest.copy`, 70)
  SRC.seed(`${BACKUP_PREFIX}${DIFF}/backup.manifest`, 70)
  SRC.seed(walKey(6), 100)
  const third = await run(env, NOW + 30 * 60_000)
  assert.equal(third.ok, true, JSON.stringify(third))
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${DIFF}/backup.manifest`))
  assert.ok(DST.objects.has(walKey(6)))
})

test('a planted key is rejected, not copied, and fails the run; the last success time is kept', async () => {
  const { SRC, DST, env } = setup()
  const first = await run(env)
  SRC.seed(`${ARCHIVE_PREFIX}18-1/junk.txt`, 5)
  const s = await run(env, NOW + 15 * 60_000)
  assert.equal(s.ok, false)
  assert.ok(s.rejected.includes(`${ARCHIVE_PREFIX}18-1/junk.txt`))
  assert.ok(!DST.objects.has(`${ARCHIVE_PREFIX}18-1/junk.txt`))
  assert.equal(s.lastSuccessAt, first.lastRunAt)
})

test('a vault key with a different size is reported as mismatch and never overwritten', async () => {
  const { DST, env } = setup()
  DST.seed(walKey(3), 99)
  const s = await run(env)
  assert.equal(s.ok, false)
  assert.equal(s.mismatch[0].key, walKey(3))
  assert.equal(DST.objects.get(walKey(3)).bytes.length, 99)
  assert.ok(DST.objects.has(walKey(4)), 'an existing key leaves no gap, so later WAL still copies')
})

test('a failed WAL copy stops the WAL phase (no gap), and the next run fills it in order', async () => {
  const { DST, env } = setup()
  DST.failPut.add(walKey(3))
  const s = await run(env)
  assert.equal(s.ok, false)
  assert.equal(s.failed[0].key, walKey(3))
  assert.ok(DST.objects.has(walKey(2)))
  assert.ok(!DST.objects.has(walKey(4)), 'nothing after the failed key')
  assert.equal(s.backlogWal, 4) // 3, the .backup file of segment 2, 4 and 5 are left
  assert.ok(s.oldestUncopiedAge > 0)
  DST.failPut.clear()
  const next = await run(env, NOW + 15 * 60_000)
  assert.equal(next.ok, true, JSON.stringify(next))
  for (let i = 1; i <= 5; i++) assert.ok(DST.objects.has(walKey(i)))
})

test('a failed file holds back its folder manifest, so the folder never looks complete', async () => {
  const { DST, env } = setup()
  DST.failPut.add(`${BACKUP_PREFIX}${FULL}/pg_data/base/5/16386.zst`)
  const s = await run(env)
  assert.equal(s.ok, false)
  assert.ok(!DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`))
  DST.failPut.clear()
  assert.equal((await run(env, NOW + 15 * 60_000)).ok, true)
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`))
})

test('the object cap spreads a backlog over several runs and reports capped', async () => {
  const { DST, env } = setup()
  env.MAX_OBJECTS = '4'
  const s = await run(env)
  assert.equal(s.capped, true)
  assert.ok(s.backlogWal > 0)
  let n = 0
  while (!DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`) && n++ < 10) await run(env, NOW + n * 15 * 60_000)
  const last = await run(env, NOW + 20 * 15 * 60_000)
  assert.equal(last.capped, false)
  assert.equal(last.backlogWal, 0)
  for (let i = 1; i <= 5; i++) assert.ok(DST.objects.has(walKey(i)))
})

test('Workers Free: no run makes more than 45 R2 calls, and a 1,279 file full backup still drains', async () => {
  const { SRC, DST, env } = setup()
  delete env.MAX_OPS // the default, 45
  for (let i = 0; i < 1279; i++) SRC.seed(`${BACKUP_PREFIX}${FULL}/pg_data/base/5/${20000 + i}.zst`, 50)
  for (let i = 6; i <= 30; i++) SRC.seed(walKey(i), 100)
  let runs = 0
  let max = 0
  while (!DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`) && runs < 200) {
    const { s, calls } = await counted(env, NOW + runs * 2 * 60_000)
    assert.equal(s.ops, calls, 'the status counts every call')
    assert.ok(calls <= 45, `run ${runs} made ${calls} calls`)
    assert.equal(s.failedCount + s.mismatchCount + s.rejectedCount, 0)
    max = Math.max(max, calls)
    runs++
  }
  for (let i = 1; i <= 30; i++) assert.ok(DST.objects.has(walKey(i)), `WAL ${i}`)
  // AC-5: a finished base backup reaches the vault within 6 hours, that is 180 runs at one every 2 minutes
  // (this one takes about 110 runs, 3.7 hours).
  assert.ok(runs <= 180, `took ${runs} runs`)
  assert.ok(max >= 40, 'runs use their budget')
  // steady state: nothing to copy, about 13 listing calls plus the two status writes
  const { s, calls } = await counted(env, NOW + 300 * 60_000)
  assert.equal(s.copied, 0)
  assert.equal(s.ok, true)
  assert.ok(calls <= 15, `steady run made ${calls} calls`)
})

test('folders complete strictly oldest first: a failure in one holds back the newer ones', async () => {
  const { SRC, DST, env } = setup()
  SRC.seed(`${BACKUP_PREFIX}${DIFF}/backup.manifest`, 55) // the differential is finished too
  DST.failPut.add(`${BACKUP_PREFIX}${FULL}/pg_data/base/5/16386.zst`)
  const s = await run(env)
  assert.equal(s.ok, false)
  assert.ok(![...DST.objects.keys()].some((k) => k.includes(DIFF)), 'newer folder waits')
  DST.failPut.clear()
  assert.equal((await run(env, NOW + 2 * 60_000)).ok, true)
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`))
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${DIFF}/backup.manifest`))
  // with both complete, a steady run checks only the newest folder
  const { calls } = await counted(env, NOW + 4 * 60_000)
  assert.ok(calls <= 15, `steady run made ${calls} calls`)
})

// --- task 16: hijack defences, SKIP_LABELS, call budget, backup lag, refused put -------------------------

const segName = (tl, log, n) => [tl, log, n].map((x) => x.toString(16).toUpperCase().padStart(8, '0')).join('')
const walIn = (tl, log, n) => `${ARCHIVE_PREFIX}18-1/${segName(tl, log, n).slice(0, 16)}/${segName(tl, log, n)}-${'d'.repeat(40)}.zst`

for (const [name, plant] of [
  ['a WAL key under archive id 18-999', (SRC) => SRC.seed(`${ARCHIVE_PREFIX}18-999/0000000100000000/${segName(1, 0, 9)}.zst`, 100)],
  ['a WAL folder two steps above the vault newest', (SRC) => SRC.seed(walIn(1, 2, 0), 100)],
  ['a WAL key on timeline 2 with no 00000002.history', (SRC) => SRC.seed(walIn(2, 0, 7), 100)],
  ['a label 99991231-235959F with a backup.manifest', (SRC) => {
    SRC.seed(`${BACKUP_PREFIX}99991231-235959F/pg_data/x.zst`, 50)
    SRC.seed(`${BACKUP_PREFIX}99991231-235959F/backup.manifest`, 60)
  }],
]) {
  test(`hijack: ${name} is rejected, fails the run, and moves neither the WAL window nor the newest folder`, async () => {
    const { SRC, DST, env } = setup()
    assert.equal((await run(env)).ok, true)
    const before = new Set(DST.objects.keys())
    plant(SRC)
    const s = await run(env, NOW + 2 * 60_000)
    assert.equal(s.ok, false)
    assert.ok(s.rejectedCount >= 1, JSON.stringify(s.rejected))
    const added = [...DST.objects.keys()].filter((k) => !before.has(k) && k !== STATUS_KEY)
    assert.deepEqual(added, [], 'nothing planted reached the vault')
    // real work goes on where it was: the next WAL file and the finished differential both reach the vault
    SRC.seed(walKey(6), 100)
    SRC.seed(`${BACKUP_PREFIX}${DIFF}/backup.manifest`, 70)
    const next = await run(env, NOW + 4 * 60_000)
    assert.ok(DST.objects.has(walKey(6)))
    assert.ok(DST.objects.has(`${BACKUP_PREFIX}${DIFF}/backup.manifest`))
    assert.equal(next.ok, false, 'still failing while the planted key is there')
  })
}

test('SKIP_LABELS: a folder that can never complete is set aside, and the newer one goes on', async () => {
  const { SRC, DST, env } = setup()
  SRC.seed(`${BACKUP_PREFIX}${DIFF}/backup.manifest`, 55)
  DST.seed(`${BACKUP_PREFIX}${FULL}/pg_data/base/5/16386.zst`, 1) // a wrong copy, locked in the vault
  const stuck = await run(env)
  assert.equal(stuck.ok, false)
  assert.ok(!DST.objects.has(`${BACKUP_PREFIX}${DIFF}/backup.manifest`), 'the newer folder waits')
  assert.ok(stuck.oldestUnvaultedBackupAge > 0)
  env.SKIP_LABELS = FULL
  const s = await run(env, NOW + 2 * 60_000)
  assert.equal(s.ok, true, JSON.stringify(s))
  assert.deepEqual(s.skipped, [FULL])
  assert.ok(DST.objects.has(`${BACKUP_PREFIX}${DIFF}/backup.manifest`))
  assert.ok(!DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`))
  assert.equal(s.oldestUnvaultedBackupAge, 0)
})

test('Workers Free: a first run against 20,000 source WAL keys stays within 45 calls', async () => {
  const { SRC, env } = setup()
  delete env.MAX_OPS
  for (let i = 6; i <= 20_000; i++) SRC.seed(walKey(i), 100)
  const { s, calls } = await counted(env)
  assert.ok(calls <= 45, `made ${calls} calls`)
  assert.equal(s.ops, calls)
  assert.equal(s.capped, true)
  assert.ok(s.copied > 0)
  assert.equal(s.failedCount + s.mismatchCount + s.rejectedCount, 0, JSON.stringify(s.rejected))
})

test('a listing never runs past the budget: with too few calls the run stops and still writes both statuses', async () => {
  const { SRC, DST, env } = setup()
  env.MAX_OPS = '6'
  const { s, calls } = await counted(env)
  assert.ok(calls <= 6, `made ${calls} calls`)
  assert.equal(s.ops, calls)
  assert.equal(s.capped, true)
  assert.ok(SRC.objects.has(STATUS_KEY) && DST.objects.has(STATUS_KEY))
})

test('oldestUnvaultedBackupAge grows while a finished folder waits and drops to 0 once it is complete', async () => {
  const { SRC, DST, env } = setup()
  delete env.MAX_OPS
  for (let i = 0; i < 200; i++) SRC.seed(`${BACKUP_PREFIX}${FULL}/pg_data/base/5/${20000 + i}.zst`, 50)
  const first = await run(env)
  assert.ok(first.oldestUnvaultedBackupAge > 0)
  const later = await run(env, NOW + 60 * 60_000)
  assert.ok(later.oldestUnvaultedBackupAge > first.oldestUnvaultedBackupAge)
  let n = 2
  while (!DST.objects.has(`${BACKUP_PREFIX}${FULL}/backup.manifest`) && n < 100) await run(env, NOW + n++ * 2 * 60_000)
  assert.equal((await run(env, NOW + n * 2 * 60_000)).oldestUnvaultedBackupAge, 0)
})

test('the status read comes from the vault copy, so a forged copy in the source cannot fake a success', async () => {
  const { SRC, env } = setup()
  SRC.seed(`${ARCHIVE_PREFIX}18-1/junk.txt`, 5) // every run fails
  await run(env)
  await SRC.put(STATUS_KEY, JSON.stringify({ lastSuccessAt: '2026-11-27T16:59:00.000Z' }))
  const s = await run(env, NOW + 2 * 60_000)
  assert.equal(s.lastSuccessAt, null)
})

test('a refused put cancels the source body instead of leaving it open', async () => {
  const { SRC, DST, env } = setup()
  const put = DST.put.bind(DST)
  DST.put = async (key, value, options) => {
    if (key === walKey(1)) { DST.calls++; DST.seed(key, 100); return null } // an overlapping run got there first
    return put(key, value, options)
  }
  const s = await run(env)
  assert.equal(s.ok, true, JSON.stringify(s))
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(SRC.cancelled >= 1, 'source body cancelled')
})
