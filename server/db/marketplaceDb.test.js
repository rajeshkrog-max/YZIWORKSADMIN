// Spec 0005, slice 1: the marketplace database in process, against PGlite over a real Postgres socket.
// Covers the happy path (AC-11, AC-4), the database going away and coming back (AC-9), the
// classifier, and what may be logged (AC-13). No Postgres install, no network. Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb } from './testDb.js'
import { addStoreCheck, listStoreChecks } from './storeCheck.js'
import { MarketplaceUnavailableError, createMarketplaceDb, describeDbError, isDatabaseUnavailable } from './client.js'
import { createMarketplaceHandler } from '../marketplace.js'
import { MarketplaceError, StaleVersionError } from './errors.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let t
before(async () => {
  // Two pools reach this database in the drills below (the harness's and the marketplace's).
  t = await createTestDb({ maxConnections: 4 })
})
after(async () => {
  await t?.close()
})

// A fake response that records what sendJson wrote.
function fakeRes() {
  return { status: null, body: null }
}
const sendJson = (res, status, body) => {
  res.status = status
  res.body = body
}

test('every migration is applied: store_check has the columns the spec names', async () => {
  const { rows } = await t.pglite.query(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'store_check' ORDER BY ordinal_position`,
  )
  assert.deepEqual(
    rows.map((r) => [r.column_name, r.data_type, r.is_nullable]),
    [
      ['id', 'uuid', 'NO'],
      ['note', 'text', 'NO'],
      ['created_at', 'timestamp with time zone', 'NO'],
    ],
  )
  const ext = await t.pglite.query(`SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm', 'citext') ORDER BY extname`)
  assert.deepEqual(ext.rows.map((r) => r.extname), ['citext', 'pg_trgm'])
})

test('a StoreCheck row is written through the repository and read back unchanged', async () => {
  const written = await addStoreCheck(t.prisma, 'before restart')
  // UUID v7: made in Node by Prisma, version nibble 7, time ordered (rule 2).
  assert.match(written.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.ok(written.createdAt instanceof Date)
  const second = await addStoreCheck(t.prisma, 'second')
  assert.ok(second.id > written.id, 'v7 ids sort by creation time')

  const rows = await listStoreChecks(t.prisma)
  const found = rows.find((r) => r.id === written.id)
  assert.equal(found.note, 'before restart')
  assert.equal(found.createdAt.getTime(), written.createdAt.getTime())
})

test('marketplace route: 503 while the database is gone, works again when it returns, no restart', async () => {
  const logs = []
  const db = createMarketplaceDb({ url: t.url, poolMax: 2, healthIntervalMs: 100, log: (line) => logs.push(line) })
  const routes = [
    {
      method: 'GET',
      path: '/api/marketplace/_check',
      handler: async ({ res, prisma, sendJson: send }) => send(res, 200, { rows: (await listStoreChecks(prisma)).length }),
    },
  ]
  const handle = createMarketplaceHandler({ db, routes, sendJson, log: (line) => logs.push(line) })
  const call = async () => {
    const res = fakeRes()
    await handle({ method: 'GET' }, res, '/api/marketplace/_check')
    return res
  }

  try {
    db.start()
    await sleep(250)
    assert.equal(db.health(), 'up')
    const ok = await call()
    assert.equal(ok.status, 200)
    assert.ok(ok.body.rows >= 0)

    await t.stopSocket()
    const down = await call()
    assert.equal(down.status, 503)
    assert.deepEqual(down.body, { error: 'marketplace_unavailable' })
    await sleep(400)
    assert.equal(db.health(), 'down')

    await t.startSocket()
    await sleep(400)
    assert.equal(db.health(), 'up')
    // The first request after a restart may still fail once (accepted by the spec); a later one must work.
    let back = await call()
    if (back.status !== 200) back = await call()
    assert.equal(back.status, 200)

    // AC-13: what was logged names codes only, never a message, host or port.
    assert.ok(logs.length > 0)
    for (const line of logs) assert.doesNotMatch(line, /127\.0\.0\.1|Can't reach|invocation/)
  } finally {
    await t.startSocket()
    await db.stop()
  }
})

test('an unknown marketplace path is a 404 and never touches the database', async () => {
  const db = { getClient: () => assert.fail('must not connect for an unknown path') }
  const handle = createMarketplaceHandler({ db, routes: [], sendJson })
  const res = fakeRes()
  await handle({ method: 'GET' }, res, '/api/marketplace/nope')
  assert.equal(res.status, 404)
})

test('MARKETPLACE_DATABASE_URL unset: health is off, routes answer 503, nothing runs in the background', async () => {
  const db = createMarketplaceDb({ url: '' })
  db.start()
  assert.equal(db.health(), 'off')
  await assert.rejects(db.getClient(), MarketplaceUnavailableError)
  const routes = [{ method: 'GET', path: '/api/marketplace/x', handler: () => assert.fail('no database') }]
  const res = fakeRes()
  await createMarketplaceHandler({ db, routes, sendJson, log: () => {} })({ method: 'GET' }, res, '/api/marketplace/x')
  assert.equal(res.status, 503)
  assert.deepEqual(res.body, { error: 'marketplace_unavailable' })
  await db.stop()
})

test('a missing generated client answers 503 instead of stopping the backend', async () => {
  const logs = []
  const db = createMarketplaceDb({
    url: 'postgresql://nobody@127.0.0.1:1/none',
    loadGeneratedClient: () => Promise.reject(Object.assign(new Error('Cannot find module'), { code: 'ERR_MODULE_NOT_FOUND' })),
    log: (line) => logs.push(line),
  })
  const err = await db.getClient().catch((e) => e)
  assert.ok(err instanceof MarketplaceUnavailableError)
  assert.equal(isDatabaseUnavailable(err), true)
  assert.deepEqual(logs, ['[marketplace] client could not load: code=ERR_MODULE_NOT_FOUND'])
  await db.stop()
})

test('a database that never answers is reported down within the health timeout', async () => {
  // A listening socket that accepts and then says nothing: health must not wait on it.
  const net = await import('node:net')
  const silent = net.createServer(() => {})
  await new Promise((r) => silent.listen(0, '127.0.0.1', r))
  const db = createMarketplaceDb({
    url: `postgresql://x@127.0.0.1:${silent.address().port}/x`,
    healthTimeoutMs: 200,
    log: () => {},
  })
  const started = Date.now()
  await db.checkOnce()
  assert.equal(db.health(), 'down')
  assert.ok(Date.now() - started < 1500)
  await db.stop()
  silent.close()
})

test('classifier: connection failures are "unavailable", data errors are not', () => {
  const yes = [
    Object.assign(new Error('x'), { code: 'ECONNREFUSED' }),
    Object.assign(new Error('x'), { code: 'ENOENT' }),
    Object.assign(new Error('x'), { code: 'P1001' }),
    Object.assign(new Error('x'), { code: 'P1017' }),
    Object.assign(new Error('x'), { code: '57P01' }),
    Object.assign(new Error('x'), { code: '57P03' }),
    Object.assign(new Error('x'), { code: '08006' }),
    new Error('timeout exceeded when trying to connect'),
    // Prisma 7 wraps the adapter's error; the code sits further down the cause chain.
    new Error('wrapped', { cause: { kind: 'DatabaseNotReachable', host: 'h', port: 1 } }),
    new Error('wrapped', { cause: { kind: 'postgres', code: '57P01' } }),
    new Error('wrapped', { cause: new Error('deeper', { cause: { originalCode: '08001' } }) }),
    new MarketplaceUnavailableError('not_configured'),
  ]
  for (const err of yes) assert.equal(isDatabaseUnavailable(err), true, `${err.code ?? err.message}`)

  const no = [
    Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    Object.assign(new Error('x'), { code: '23505' }),
    new Error('wrapped', { cause: { kind: 'UniqueConstraintViolation' } }),
    new Error('plain bug'),
    null,
    undefined,
  ]
  for (const err of no) assert.equal(isDatabaseUnavailable(err), false, `${err?.code ?? err?.message}`)
})

test('describeDbError gives code and model only, never the message', () => {
  const err = Object.assign(new Error('Unique constraint failed on the fields: (`email`) value priya@example.com'), {
    code: 'P2002',
    meta: { modelName: 'Profile' },
  })
  assert.deepEqual(describeDbError(err), { code: 'P2002', model: 'Profile' })
  assert.doesNotMatch(JSON.stringify(describeDbError(err)), /priya|email/)
  assert.deepEqual(describeDbError(new Error('x', { cause: { kind: 'postgres', code: '57P01' } })), { code: '57P01' })
})

test('spec 0006: a known marketplace error answers its own status and body, and logs nothing', async () => {
  const logs = []
  const db = { getClient: async () => ({}) }
  const throwing = (err) => [{ method: 'POST', path: '/api/marketplace/x', handler: async () => { throw err } }]
  const cases = [
    [new MarketplaceError(422, { error: 'age_rule' }), 422, { error: 'age_rule' }],
    [new StaleVersionError(), 409, { error: 'stale_version' }],
    [new MarketplaceError(409, { error: 'conflict', applicationId: 'a1' }), 409, { error: 'conflict', applicationId: 'a1' }],
    [Object.assign(new Error('Unique constraint failed: priya@example.com'), { code: 'P2002' }), 409, { error: 'conflict' }],
    [Object.assign(new Error('x'), { code: 'P2025' }), 404, { error: 'not_found' }],
  ]
  for (const [err, status, body] of cases) {
    const res = fakeRes()
    // A same site POST (spec 0007 AC-23: Origin plus X-YZI-Client on every state changing request).
    const req = { method: 'POST', headers: { origin: 'https://yziworks.com', 'x-yzi-client': 'web' } }
    await createMarketplaceHandler({ db, routes: throwing(err), sendJson, log: (l) => logs.push(l) })(req, res, '/api/marketplace/x')
    assert.equal(res.status, status)
    assert.deepEqual(res.body, body)
  }
  assert.deepEqual(logs, [], 'expected answers are not errors worth a log line')
})

test('spec 0006: an unknown error is still a 500 with a code only log line', async () => {
  const logs = []
  const db = { getClient: async () => ({}) }
  const routes = [{ method: 'GET', path: '/api/marketplace/y', handler: async () => { throw Object.assign(new Error('secret value 9876543210'), { code: 'P2010' }) } }]
  const res = fakeRes()
  await createMarketplaceHandler({ db, routes, sendJson, log: (l) => logs.push(l) })({ method: 'GET' }, res, '/api/marketplace/y')
  assert.equal(res.status, 500)
  assert.deepEqual(res.body, { error: 'Internal server error' })
  assert.deepEqual(logs, ['[marketplace] GET /api/marketplace/y failed: code=P2010'])
})
