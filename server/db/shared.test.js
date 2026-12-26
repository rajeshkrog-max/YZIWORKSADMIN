// Spec 0006 shared.js: the helpers every repository leans on (paging capped at 50, the version a client
// sends back for AC-10, date only columns, allow lists for writes). Pure. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_PAGE, allowed, dateColumn, inTransaction, pageArgs, pageResult, requireVersion, scalarsOf, textOrNull } from './shared.js'

test('pageArgs: newest first, default 20, never more than 50, never less than 1', () => {
  assert.deepEqual(pageArgs(), { take: 20, orderBy: { id: 'desc' } })
  assert.equal(pageArgs({ limit: 1000 }).take, MAX_PAGE)
  assert.equal(MAX_PAGE, 50)
  assert.equal(pageArgs({ limit: '7' }).take, 7)
  assert.equal(pageArgs({ limit: -3 }).take, 1)
  assert.equal(pageArgs({ limit: 'lots' }).take, 20)
})

test('pageArgs: a cursor skips the row it names', () => {
  assert.deepEqual(pageArgs({ cursor: 'abc', limit: 5 }), { take: 5, orderBy: { id: 'desc' }, cursor: { id: 'abc' }, skip: 1 })
})

test('pageResult: drops rows the viewer may not see, and gives a cursor only on a full page', () => {
  const rows = [{ id: 'c' }, { id: 'b' }]
  assert.deepEqual(pageResult(rows, [{ id: 'c' }, null], 2), { items: [{ id: 'c' }], nextCursor: 'b' })
  assert.deepEqual(pageResult(rows, [{ id: 'c' }, { id: 'b' }], 3), { items: [{ id: 'c' }, { id: 'b' }], nextCursor: null })
  assert.deepEqual(pageResult([], [], 20), { items: [], nextCursor: null })
})

test('requireVersion: a positive whole number, from a number or a numeric string (AC-10)', () => {
  assert.equal(requireVersion(3), 3)
  assert.equal(requireVersion('4'), 4)
  for (const bad of [0, -1, 1.5, '1.5', '', null, undefined, 'abc', {}]) {
    assert.throws(() => requireVersion(bad), (e) => e.status === 422 && e.body.field === 'version', String(bad))
  }
})

test('dateColumn: YYYY-MM-DD becomes a UTC midnight Date; impossible dates and other shapes are refused', () => {
  assert.equal(dateColumn('2026-11-29', 'apply_by').toISOString(), '2026-11-29T00:00:00.000Z')
  assert.equal(dateColumn('2028-02-29', 'd').toISOString(), '2028-02-29T00:00:00.000Z')
  assert.equal(dateColumn(null, 'd'), null)
  assert.equal(dateColumn('', 'd'), null)
  for (const bad of ['2026-02-29', '2026-13-01', '29-11-2026', '2026-11-29T10:00:00Z', 20261129]) {
    assert.throws(() => dateColumn(bad, 'apply_by'), (e) => e.status === 422 && e.body.field === 'apply_by', String(bad))
  }
})

test('allowed keeps only listed keys that are present, and never a prototype key', () => {
  const input = { ...JSON.parse('{"title":"T","status":"open","__proto__":{"isAdmin":true}}'), perks: undefined }
  assert.deepEqual(allowed(input, ['title', 'perks', 'isAdmin']), { title: 'T' })
  assert.deepEqual(allowed(null, ['title']), {})
  assert.deepEqual(allowed({ payDisclosed: false, note: null }, ['payDisclosed', 'note']), { payDisclosed: false, note: null })
})

test('scalarsOf drops relations and keeps scalars, nulls and dates', () => {
  const d = new Date('2026-11-29T00:00:00Z')
  const row = { id: '1', title: 'T', ref: 1001, closedAt: null, publishedAt: d, employer: { id: 'e' }, tags: [{ tagId: 't' }] }
  assert.deepEqual(scalarsOf(row), { id: '1', title: 'T', ref: 1001, closedAt: null, publishedAt: d })
  assert.deepEqual(scalarsOf(null), {})
})

test('textOrNull trims, and turns empty into null', () => {
  assert.equal(textOrNull('  hi  '), 'hi')
  assert.equal(textOrNull('   '), null)
  assert.equal(textOrNull(null), null)
  assert.equal(textOrNull(42), '42')
})

test('inTransaction opens a transaction on a client, and joins one when given a transaction', async () => {
  const calls = []
  const client = { $transaction: async (fn) => { calls.push('opened'); return fn('tx') } }
  assert.equal(await inTransaction(client, async (tx) => `ran in ${tx}`), 'ran in tx')
  assert.deepEqual(calls, ['opened'])
  const tx = { user: {} } // a transaction client has no $transaction
  assert.equal(await inTransaction(tx, async (t) => t === tx), true)
})
