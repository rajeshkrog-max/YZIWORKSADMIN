// Spec 0006 activity.js: what the activity log records (covers: AC-7 one row per changed column, call 6
// personal fields named without values, AC-15 viewed rows). The transaction is faked at the database
// boundary so each written row can be read exactly. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { SYSTEM_ACTOR, actorOf, diffFields, listActivity, logChanges, logCreate, logEvent, logView } from './activity.js'

/** A fake transaction that records what would be inserted into activity_log. */
function fakeTx() {
  const written = []
  return {
    written,
    activityLog: {
      create: async ({ data }) => (written.push(data), data),
      createMany: async ({ data }) => (written.push(...data), { count: data.length }),
    },
  }
}

const admin = { userId: 'u-admin', isAdmin: true, isOwner: false }

test('actorOf: owner, admin, user and system', () => {
  assert.deepEqual(actorOf({ userId: 'u1', isOwner: true, isAdmin: true }), { id: 'u1', kind: 'owner' })
  assert.deepEqual(actorOf(admin), { id: 'u-admin', kind: 'admin' })
  assert.deepEqual(actorOf({ userId: 'u2' }), { id: 'u2', kind: 'user' })
  assert.deepEqual(actorOf({ system: true }), SYSTEM_ACTOR)
  assert.deepEqual(actorOf(null), { id: null, kind: 'system' })
})

test('diffFields: only changed columns, never id, created_at, updated_at or version', () => {
  const before = { id: '1', title: 'A', perks: null, version: 1, createdAt: new Date(1), updatedAt: new Date(1) }
  const after = { id: '1', title: 'B', perks: null, version: 2, createdAt: new Date(1), updatedAt: new Date(2) }
  assert.deepEqual(diffFields(before, after), [{ field: 'title', oldValue: 'A', newValue: 'B' }])
  assert.deepEqual(diffFields(before, { ...before }), [])
})

test('diffFields: dates as ISO strings, date only columns as YYYY-MM-DD, paise as integers', () => {
  const changes = diffFields(
    { applyBy: null, publishedAt: null, payMinPaise: 100 },
    { applyBy: new Date('2026-12-01T00:00:00Z'), publishedAt: new Date('2026-11-29T05:00:00Z'), payMinPaise: 1500000 },
  )
  assert.deepEqual(changes, [
    { field: 'applyBy', oldValue: null, newValue: '2026-12-01' },
    { field: 'publishedAt', oldValue: null, newValue: '2026-11-29T05:00:00.000Z' },
    { field: 'payMinPaise', oldValue: 100, newValue: 1500000 },
  ])
  // The same instant in two Date objects is no change.
  assert.deepEqual(diffFields({ at: new Date(5) }, { at: new Date(5) }), [])
})

test('logChanges: the status row carries the action and reason, other columns are plain updates', async () => {
  const tx = fakeTx()
  const n = await logChanges(tx, {
    actor: { id: 'u-admin', kind: 'admin' },
    entityType: 'opportunity',
    entityId: 'o1',
    before: { status: 'open', closedAt: null },
    after: { status: 'closed', closedAt: new Date('2026-11-29T00:00:00Z') },
    reason: 'filled offline',
    action: 'status_overridden',
    statusField: 'status',
  })
  assert.equal(n, 2)
  assert.deepEqual(tx.written, [
    { actorId: 'u-admin', actorKind: 'admin', entityType: 'opportunity', entityId: 'o1', action: 'status_overridden', field: 'status', oldValue: 'open', newValue: 'closed', reason: 'filled offline' },
    { actorId: 'u-admin', actorKind: 'admin', entityType: 'opportunity', entityId: 'o1', action: 'updated', field: 'closed_at', newValue: '2026-11-29T00:00:00.000Z' },
  ])
})

test('logChanges: a personal field is named by column but its values are never written (call 6)', async () => {
  const tx = fakeTx()
  await logChanges(tx, {
    actor: { id: 'u1', kind: 'user' },
    entityType: 'user',
    entityId: 'u1',
    before: { phone: null, birthDate: null, name: 'A' },
    after: { phone: '+919876543210', birthDate: new Date('2000-01-01T00:00:00Z'), name: 'Asha' },
  })
  assert.deepEqual(tx.written.map((r) => r.field), ['phone', 'birth_date', 'name'])
  for (const row of tx.written) {
    assert.equal('oldValue' in row, false, row.field)
    assert.equal('newValue' in row, false, row.field)
  }
  assert.doesNotMatch(JSON.stringify(tx.written), /9876543210|2000-01-01|Asha/)
})

test('logChanges: an application status_reason is personal, its status is not', async () => {
  const tx = fakeTx()
  await logChanges(tx, {
    actor: { id: 'u-admin', kind: 'admin' },
    entityType: 'application',
    entityId: 'a1',
    before: { status: 'applied', statusReason: null },
    after: { status: 'rejected', statusReason: 'weak spoken English' },
    reason: 'weak spoken English',
    action: 'status_changed',
    statusField: 'status',
  })
  const [statusRow, reasonRow] = tx.written
  assert.equal(statusRow.newValue, 'rejected')
  assert.equal(reasonRow.field, 'status_reason')
  assert.equal('newValue' in reasonRow, false)
})

test('logChanges: nothing changed writes nothing', async () => {
  const tx = fakeTx()
  assert.equal(await logChanges(tx, { actor: SYSTEM_ACTOR, entityType: 'tag', entityId: 't', before: { a: 1 }, after: { a: 1 } }), 0)
  assert.deepEqual(tx.written, [])
})

test('a failing log write is rethrown, so the caller transaction rolls back (AC-7)', async () => {
  const tx = { activityLog: { createMany: async () => { throw new Error('permission denied') } } }
  await assert.rejects(
    logChanges(tx, { actor: SYSTEM_ACTOR, entityType: 'tag', entityId: 't', before: { a: 1 }, after: { a: 2 } }),
    /permission denied/,
  )
})

test('logCreate, logEvent and logView write one row each with the right action', async () => {
  const tx = fakeTx()
  await logCreate(tx, { actor: { id: 'u1', kind: 'user' }, entityType: 'application', entityId: 'a1' })
  await logEvent(tx, { actor: { id: 'o1', kind: 'owner' }, entityType: 'admin_grant', entityId: 'g1', action: 'granted' })
  await logView(tx, { actor: { id: 'u-admin', kind: 'admin' }, entityType: 'candidate_profile', entityId: 'p1', field: 'resume' })
  assert.deepEqual(tx.written.map((r) => [r.action, r.field ?? null, r.actorKind]), [
    ['created', null, 'user'],
    ['granted', null, 'owner'],
    ['viewed', 'resume', 'admin'],
  ])
})

test('listActivity is admin only', async () => {
  await assert.rejects(listActivity({}, { userId: 'u1' }, {}), (e) => e.status === 403)
  await assert.rejects(listActivity({}, null, {}), (e) => e.status === 403)
})
