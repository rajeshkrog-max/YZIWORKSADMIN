// Vault planner tests (spec 0005, critical scenario "Vault planner"; AC-5). Offline, run by npm test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  planVault, classifyArchiveKey, classifyBackupRoot, isFolderKey, historyDay, unvaultedBackupAge, parseList,
  ARCHIVE_PREFIX, BACKUP_PREFIX, INFO_KEYS, IGNORED_KEYS,
} from './plan.js'

const IDS = ['18-1']

const NOW = Date.parse('2026-11-28T00:20:00Z')
const T = '2026-11-27T16:55:17.000Z'
const DIR = `${ARCHIVE_PREFIX}18-1/0000000100000000/`
const wal = (n, size = 16_000_000, uploaded = T) =>
  ({ key: `${DIR}${n.toString(16).toUpperCase().padStart(24, '0')}-${'a'.repeat(40)}.zst`, size, uploaded })
const FULL = '20261127-160438F'
const DIFF = '20261127-160438F_20261127-163511D'
const fk = (label, rest) => `${BACKUP_PREFIX}${label}/${rest}`
const folder = (label, { finished = true, files = 3, size = 1000 } = {}) => ({
  label,
  src: [
    ...Array.from({ length: files }, (_, i) => ({ key: fk(label, `pg_data/base/1/${1000 + i}.zst`), size })),
    { key: fk(label, 'backup.manifest.copy'), size: 500 },
    ...(finished ? [{ key: fk(label, 'backup.manifest'), size: 500 }] : []),
  ],
})
const base = (over = {}) => ({ now: NOW, archiveIds: IDS, srcArchive: [], srcBackupPrefixes: [], srcBackupObjects: [], folders: [], dst: new Map(), ...over })
const keys = (plan, kind) => plan.copies.filter((c) => !kind || c.kind === kind).map((c) => c.to)

test('real key shapes from the bucket are classified', () => {
  assert.equal(classifyArchiveKey(`${DIR}00000001000000000000000C-0f3c0b2e9d8a7c6b5a4f3e2d1c0b9a8f7e6d5c4b.zst`, IDS), 'wal')
  assert.equal(classifyArchiveKey(`${DIR}00000001000000000000000C.00000028.backup`, IDS), 'wal')
  assert.equal(classifyArchiveKey(`${ARCHIVE_PREFIX}18-1/00000002.history`, IDS), 'wal')
  assert.equal(classifyArchiveKey(`${ARCHIVE_PREFIX}archive.info`, IDS), 'info')
  assert.equal(classifyArchiveKey(`${ARCHIVE_PREFIX}18-lock-probe.txt`, IDS), 'ignored')
  for (const bad of [
    `${ARCHIVE_PREFIX}18-1/junk.txt`, // the planted key from the spec's Cloudflare scenario
    `${ARCHIVE_PREFIX}19-1/0000000100000000/000000010000000000000001.zst`, // a major this vault does not know
    `${DIR}000000010000000000000001.zst.extra`,
    `${DIR}../../x`,
  ]) assert.equal(classifyArchiveKey(bad, IDS), 'rejected', bad)
  assert.ok(isFolderKey(fk(DIFF, 'pg_data/base/5/16384.zst'), DIFF))
  assert.ok(!isFolderKey(fk(DIFF, 'pg_data/../../x'), DIFF))
  assert.ok(!isFolderKey(fk('junk', 'x'), 'junk'))
  const root = classifyBackupRoot(
    [`${BACKUP_PREFIX}${FULL}/`, `${BACKUP_PREFIX}${DIFF}/`, `${BACKUP_PREFIX}backup.history/`, `${BACKUP_PREFIX}planted/`],
    [{ key: `${BACKUP_PREFIX}backup.info` }, { key: `${BACKUP_PREFIX}evil.bin` }],
  )
  assert.deepEqual(root.labels, [FULL, DIFF])
  assert.deepEqual(root.rejected, [`${BACKUP_PREFIX}planted/`, `${BACKUP_PREFIX}evil.bin`])
})

test('a missing WAL key is copied before any backup key', () => {
  const p = planVault(base({ srcArchive: [wal(1), wal(2)], srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`], folders: [folder(FULL)] }))
  const kinds = p.copies.map((c) => c.kind)
  assert.deepEqual(kinds.slice(0, 2), ['wal', 'wal'])
  assert.ok(kinds.indexOf('backup') > kinds.lastIndexOf('wal'))
})

test('a key already in the vault with the same size is skipped', () => {
  const p = planVault(base({ srcArchive: [wal(1), wal(2)], dst: new Map([[wal(1).key, { size: wal(1).size }]]) }))
  assert.deepEqual(keys(p, 'wal'), [wal(2).key])
  assert.equal(p.mismatch.length, 0)
})

test('a same key with a different size is a mismatch and is never overwritten', () => {
  const w = wal(1)
  const f = folder(FULL)
  const fileKey = f.src[0].key
  const p = planVault(base({
    srcArchive: [w],
    srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`],
    folders: [f],
    dst: new Map([[w.key, { size: 7 }], [fileKey, { size: 1 }]]),
  }))
  assert.deepEqual(p.mismatch.map((m) => m.key), [w.key, fileKey])
  assert.ok(!keys(p).includes(w.key))
  assert.ok(!keys(p).includes(fileKey))
  // a folder with a wrong file never gets its manifest, so it never looks complete in the vault
  assert.ok(!keys(p).includes(fk(FULL, 'backup.manifest')))
})

test('no delete is ever planned, and only the four root info keys may be replaced', () => {
  const p = planVault(base({
    srcArchive: [wal(1), { key: INFO_KEYS[0], size: 368, uploaded: T }],
    srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`],
    srcBackupObjects: [{ key: INFO_KEYS[2], size: 2672, uploaded: T }],
    folders: [folder(FULL)],
  }))
  for (const c of p.copies) {
    assert.ok(['wal', 'backup', 'info', 'history'].includes(c.kind))
    assert.ok(!('delete' in c))
    if (c.replace) assert.ok(INFO_KEYS.includes(c.to), c.to)
  }
})

test('keys outside the allowlist are rejected and never copied; the known probe is ignored', () => {
  const junk = { key: `${ARCHIVE_PREFIX}18-1/junk.txt`, size: 5, uploaded: T }
  const probe = { key: [...IGNORED_KEYS][0], size: 12, uploaded: T }
  const p = planVault(base({ srcArchive: [wal(1), junk, probe] }))
  assert.deepEqual(p.rejected, [junk.key])
  assert.deepEqual(p.ignored, [probe.key])
  assert.deepEqual(keys(p, 'wal'), [wal(1).key])
})

test('an unfinished folder (no backup.manifest yet) is held back', () => {
  const p = planVault(base({ srcBackupPrefixes: [`${BACKUP_PREFIX}${DIFF}/`], folders: [folder(DIFF, { finished: false })] }))
  assert.deepEqual(p.heldBack, [DIFF])
  assert.equal(keys(p, 'backup').length, 0)
})

test('a finished folder is copied with backup.manifest last, older folders first', () => {
  const p = planVault(base({
    srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`, `${BACKUP_PREFIX}${DIFF}/`],
    folders: [folder(DIFF), folder(FULL)],
  }))
  const b = p.copies.filter((c) => c.kind === 'backup')
  const fullIdx = b.findIndex((c) => c.to === fk(FULL, 'backup.manifest'))
  assert.equal(b.filter((c) => c.label === FULL).at(-1).to, fk(FULL, 'backup.manifest'))
  assert.equal(b.at(-1).to, fk(DIFF, 'backup.manifest'))
  assert.ok(b.at(-1).last)
  assert.ok(b.findIndex((c) => c.label === DIFF) > fullIdx)
  assert.ok(b.some((c) => c.to === fk(FULL, 'backup.manifest.copy')))
})

test('info files come after the folders, and go into history/ only when today has no copy', () => {
  const srcBackupObjects = INFO_KEYS.slice(2).map((key) => ({ key, size: 2672, uploaded: T }))
  const srcArchive = INFO_KEYS.slice(0, 2).map((key) => ({ key, size: 368, uploaded: T }))
  const input = { srcArchive, srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`], srcBackupObjects, folders: [folder(FULL)] }
  const day = historyDay(NOW)
  assert.equal(day, '20261128')

  const p = planVault(base(input))
  const kinds = p.copies.map((c) => c.kind)
  assert.ok(kinds.indexOf('info') > kinds.lastIndexOf('backup'))
  assert.deepEqual(keys(p, 'info').sort(), [...INFO_KEYS].sort())
  assert.deepEqual(keys(p, 'history').sort(), INFO_KEYS.map((k) => `history/${day}/${k}`).sort())
  assert.ok(p.copies.filter((c) => c.kind === 'history').every((c) => !c.replace))

  // vault already current, and today's history exists: nothing to do for info files
  const dst = new Map()
  for (const o of [...srcArchive, ...srcBackupObjects]) {
    dst.set(o.key, { size: o.size, srcUploaded: T })
    dst.set(`history/${day}/${o.key}`, { size: o.size })
  }
  const q = planVault(base({ ...input, dst }))
  assert.equal(keys(q, 'info').length, 0)
  assert.equal(keys(q, 'history').length, 0)

  // backup.info changed on the source (new upload time): the root copy is replaced, history is not
  const changed = srcBackupObjects.map((o) => ({ ...o, uploaded: '2026-11-28T00:10:00.000Z' }))
  const r = planVault(base({ ...input, srcBackupObjects: changed, dst }))
  assert.deepEqual(keys(r, 'info').sort(), INFO_KEYS.slice(2).sort())
  assert.equal(keys(r, 'history').length, 0)
})

test('the object cap stops in order and reports capped, with WAL keeping at least half', () => {
  const srcArchive = Array.from({ length: 30 }, (_, i) => wal(i + 1, 10))
  const p = planVault(base({
    srcArchive,
    srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`],
    folders: [folder(FULL, { files: 30, size: 10 })],
    limits: { maxObjects: 20, maxBytes: 1e9 },
  }))
  assert.equal(p.copies.filter((c) => c.kind !== 'info' && c.kind !== 'history').length, 20)
  assert.equal(keys(p, 'wal').length, 10)
  assert.deepEqual(keys(p, 'wal'), srcArchive.slice(0, 10).map((o) => o.key)) // contiguous, in order
  assert.ok(!keys(p).includes(fk(FULL, 'backup.manifest'))) // folder unfinished in the vault this run
  assert.equal(p.capped, true)
  assert.equal(p.backlogWal, 20)
})

test('WAL takes the whole cap when no folder needs copying', () => {
  const srcArchive = Array.from({ length: 30 }, (_, i) => wal(i + 1, 10))
  const p = planVault(base({ srcArchive, limits: { maxObjects: 20, maxBytes: 1e9 } }))
  assert.equal(keys(p, 'wal').length, 20)
  assert.equal(p.backlogWal, 10)
})

test('the byte cap stops too, but the first object of a phase always goes', () => {
  const p = planVault(base({ srcArchive: [wal(1, 300), wal(2, 300)], limits: { maxObjects: 100, maxBytes: 100 } }))
  assert.deepEqual(keys(p, 'wal'), [wal(1, 300).key])
  assert.equal(p.capped, true)
})

test('oldestUncopiedAge is the age of the oldest WAL left behind', () => {
  const old = wal(1, 10, '2026-11-27T22:20:00.000Z') // 2 h before NOW
  const p = planVault(base({ srcArchive: [wal(0, 10), old], limits: { maxObjects: 1, maxBytes: 1e9 } }))
  assert.equal(p.backlogWal, 1)
  assert.equal(p.oldestUncopiedAge, 7200)
  assert.equal(planVault(base({ srcArchive: [wal(0, 10)] })).oldestUncopiedAge, 0)
})

// --- task 16: archive ids, hijack rules, SKIP_LABELS, call budget, backup lag -----------------------------

const seg = (tl, log, n) => [tl, log, n].map((x) => x.toString(16).toUpperCase().padStart(8, '0')).join('')
const walAt = (tl, log, n, size = 100) =>
  ({ key: `${ARCHIVE_PREFIX}18-1/${seg(tl, log, n).slice(0, 16)}/${seg(tl, log, n)}-${'c'.repeat(40)}.zst`, size, uploaded: T })
const WIN = { id: '18-1', newest: '0000000100000003' }

test('ARCHIVE_IDS: an id outside the list is rejected once, as its folder, and nothing under it is copied', () => {
  assert.equal(classifyArchiveKey(`${ARCHIVE_PREFIX}19-2/0000000100000000/000000010000000000000001.zst`, IDS), 'rejected')
  assert.equal(classifyArchiveKey(`${ARCHIVE_PREFIX}19-2/0000000100000000/000000010000000000000001.zst`, ['18-1', '19-2']), 'wal')
  assert.deepEqual(parseList(' 18-1, 19-2 ,'), ['18-1', '19-2'])
  const planted = [1, 2].map((n) => ({ key: `${ARCHIVE_PREFIX}18-999/0000000100000000/${seg(1, 0, n)}.zst`, size: 9, uploaded: T }))
  const p = planVault(base({
    srcArchiveRoot: { prefixes: [`${ARCHIVE_PREFIX}18-1/`, `${ARCHIVE_PREFIX}18-999/`], objects: [] },
    srcArchive: [wal(1), ...planted],
  }))
  assert.deepEqual(p.rejected, [`${ARCHIVE_PREFIX}18-999/`])
  assert.deepEqual(keys(p, 'wal'), [wal(1).key])
  assert.throws(() => planVault(base({ archiveIds: [] })), /ARCHIVE_IDS/)
})

test('one step rule: a WAL folder more than one step above the vault newest is rejected', () => {
  const ok = [walAt(1, 3, 5), walAt(1, 4, 0)]
  const far = walAt(1, 5, 0)
  const p = planVault(base({ srcArchive: [...ok, far], walWindow: WIN }))
  assert.deepEqual(keys(p, 'wal'), ok.map((o) => o.key))
  assert.deepEqual(p.rejected, [far.key])
  // an empty vault has no newest folder yet: the rule is off
  assert.deepEqual(keys(planVault(base({ srcArchive: [...ok, far] })), 'wal'), [...ok, far].map((o) => o.key))
})

test('timeline rule: a WAL key above timeline 1 needs its .history file in the source or the vault', () => {
  const tl2 = walAt(2, 3, 9)
  const hist = { key: `${ARCHIVE_PREFIX}18-1/00000002.history`, size: 40, uploaded: T }
  assert.deepEqual(planVault(base({ srcArchive: [tl2], walWindow: WIN })).rejected, [tl2.key])
  const withSrc = planVault(base({ srcArchive: [hist, tl2], walWindow: WIN }))
  assert.deepEqual(withSrc.rejected, [])
  assert.deepEqual(keys(withSrc, 'wal'), [hist.key, tl2.key])
  const withDst = planVault(base({ srcArchive: [tl2], walWindow: WIN, dst: new Map([[hist.key, { size: 40 }]]) }))
  assert.deepEqual(keys(withDst, 'wal'), [tl2.key])
  // a .history file of another archive id does not count
  const other = new Map([[`${ARCHIVE_PREFIX}18-2/00000002.history`, { size: 40 }]])
  assert.deepEqual(planVault(base({ archiveIds: ['18-1', '18-2'], srcArchive: [tl2], walWindow: WIN, dst: other })).rejected, [tl2.key])
})

test('future label rule: a label dated over an hour after the run is rejected and never copied', () => {
  const FUTURE = '99991231-235959F'
  const SOON = '20261128-005000F' // 30 min after NOW: a backup that started on a slightly fast clock
  const LATER = '20261128-022000F' // 2 h after NOW
  const p = planVault(base({
    srcBackupPrefixes: [FULL, SOON, LATER, FUTURE].map((l) => `${BACKUP_PREFIX}${l}/`),
    folders: [folder(FULL), folder(SOON), folder(LATER), folder(FUTURE)],
  }))
  assert.deepEqual(p.rejected.sort(), [`${BACKUP_PREFIX}${LATER}/`, `${BACKUP_PREFIX}${FUTURE}/`])
  assert.deepEqual([...new Set(keys(p, 'backup').map((k) => k.split('/')[3]))], [FULL, SOON])
  assert.deepEqual(classifyBackupRoot([`${BACKUP_PREFIX}${FUTURE}/`], [], { now: NOW }).labels, [])
})

test('SKIP_LABELS: a label set aside is never copied, never blocks and is reported as skipped', () => {
  const p = planVault(base({
    skipLabels: [FULL],
    srcBackupPrefixes: [`${BACKUP_PREFIX}${FULL}/`, `${BACKUP_PREFIX}${DIFF}/`],
    folders: [folder(FULL), folder(DIFF)],
    dst: new Map([[fk(FULL, 'pg_data/base/1/1000.zst'), { size: 1 }]]), // would be a mismatch if not skipped
  }))
  assert.deepEqual(p.skipped, [FULL])
  assert.deepEqual(p.mismatch, [])
  assert.ok(keys(p, 'backup').every((k) => k.includes(DIFF)))
  assert.ok(keys(p, 'backup').includes(fk(DIFF, 'backup.manifest')))
})

test('call budget: the info and history copies are reserved first, then objects at two calls each', () => {
  const srcArchive = [...INFO_KEYS.slice(0, 2).map((key) => ({ key, size: 368, uploaded: T })),
    ...Array.from({ length: 30 }, (_, i) => wal(i + 1, 10))]
  const srcBackupObjects = INFO_KEYS.slice(2).map((key) => ({ key, size: 2672, uploaded: T }))
  const p = planVault(base({ srcArchive, srcBackupObjects, limits: { maxCalls: 26 } })) // 8 info copies = 16 calls
  assert.equal(keys(p, 'info').length + keys(p, 'history').length, 8)
  assert.equal(keys(p, 'wal').length, 5)
  assert.equal(p.capped, true)
  assert.equal(planVault(base({ srcArchive, srcBackupObjects, limits: { maxCalls: 10 } })).copies.filter((c) => c.kind === 'wal').length, 0)
})

test('backup lag: the oldest finished folder not complete in the vault, 0 once complete', () => {
  const f = (label, uploaded) => ({ label, src: [{ key: fk(label, 'backup.manifest'), size: 5, uploaded }] })
  const folders = [f(FULL, '2026-11-27T22:20:00.000Z'), f(DIFF, '2026-11-28T00:00:00.000Z')]
  assert.equal(unvaultedBackupAge({ now: NOW, folders }), 7200)
  assert.equal(unvaultedBackupAge({ now: NOW, folders, completed: new Set([FULL]) }), 1200)
  assert.equal(unvaultedBackupAge({ now: NOW, folders, completed: new Set([FULL, DIFF]) }), 0)
  // a folder the run did not list: its label's start time stands in (older than its end, so the age errs high)
  assert.equal(unvaultedBackupAge({ now: NOW, folders, completed: new Set([FULL, DIFF]), unlisted: ['20261127-232000F'] }), 3600)
})
