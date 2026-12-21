// Scope feature 27 over real HTTP: admins and owners see the Sera payments, nobody else does.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createTestDb } from '../db/testDb.js'
import { createMarketplaceHandler } from '../marketplace.js'
import { MOCK_GOOGLE_TOKEN } from '../../netlify/lib/seraLogin/index.js'

const ORIGIN = 'http://localhost:5173'
const OWNER = 'owner@payroutes.test'
const ENV = { SITE_ORIGINS: ORIGIN, MARKETPLACE_SESSION_SECRET: 'p'.repeat(48), SERA_ALLOW_MOCK_LOGIN: '1', MARKETPLACE_OWNER_EMAILS: OWNER }

const orders = [
  { orderId: 'order_old', email: 'a@x.test', phone: '9000000001', amountPaise: 24900, currency: 'INR', status: 'verified', used: true, usedBySessionId: 's1', paymentId: 'pay_a', verifiedVia: 'webhook', createdAt: '2026-12-01T10:00:00.000Z', objectKey: 'sera-interviews/secret.pdf', sessionId: 's1' },
  { orderId: 'order_failed', email: 'b@x.test', amountPaise: 24900, status: 'created', lastFailure: { code: 'BAD_REQUEST_ERROR', reason: 'payment_failed' }, createdAt: '2026-12-02T10:00:00.000Z' },
  { orderId: 'order_open', email: 'c@x.test', amountPaise: 24900, status: 'created', createdAt: '2026-12-03T10:00:00.000Z' },
  { orderId: 'order_twice', email: 'd@x.test', amountPaise: 24900, status: 'verified', used: false, paymentId: 'pay_d', extraPaymentIds: ['pay_d2'], reconciled: true, createdAt: '2026-12-04T10:00:00.000Z' },
]

let t
let server
let base
before(async () => {
  process.env.MARKETPLACE_OWNER_EMAILS = OWNER
  t = await createTestDb()
  const handle = createMarketplaceHandler({
    db: { getClient: async () => t.prisma },
    sendJson: () => assert.fail('real responses only'),
    env: ENV,
    log: () => {},
    payments: { listOrders: async () => orders, getSession: async (id) => (id === 's1' ? { status: 'completed', rejoinToken: 'never-send-me', firstName: 'Asha' } : null) },
  })
  server = http.createServer((req, res) => handle(req, res, new URL(req.url, 'http://x').pathname))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  await new Promise((r) => server?.close(r))
  await t?.close()
})

async function signIn(email, name = 'Person') {
  const res = await fetch(`${base}/api/marketplace/auth/google`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/json' },
    body: JSON.stringify({ accessToken: MOCK_GOOGLE_TOKEN, mockEmail: email, mockName: name }),
  })
  assert.equal(res.status, 200)
  return res.headers.get('set-cookie').split(';')[0]
}
const payments = (cookie) => fetch(`${base}/api/marketplace/hr/payments`, { headers: cookie ? { cookie } : {} })

test('guests and ordinary accounts are refused; HR without admin rights too', async () => {
  assert.equal((await payments()).status, 401)
  const candidate = await signIn('someone@payroutes.test')
  assert.equal((await payments(candidate)).status, 403)

  const owner = await signIn(OWNER)
  const hr = await signIn('hr@payroutes.test')
  const granted = await fetch(`${base}/api/marketplace/hr/team`, {
    method: 'POST',
    headers: { cookie: owner, origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'hr@payroutes.test', role: 'hr' }),
  })
  assert.ok(granted.ok, `grant ${granted.status}`)
  assert.equal((await payments(hr)).status, 403)
})

test('an owner sees every order with its state, newest first, and nothing private beyond contact details', async () => {
  const res = await payments(await signIn(OWNER))
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.deepEqual(data.items.map((i) => [i.orderId, i.status]), [['order_twice', 'paid'], ['order_open', 'unpaid'], ['order_failed', 'failed'], ['order_old', 'paid']])
  assert.deepEqual(data.totals, { paid: 2, paidPaise: 49800, failed: 1, unpaid: 1, paidNotUsed: 1, refundNeeded: 1 })
  const [twice, , failed, old] = data.items
  assert.deepEqual([twice.interviewUsed, twice.extraPaymentIds, twice.confirmedBy], [false, ['pay_d2'], 'recheck'])
  assert.equal(failed.failureReason, 'payment_failed')
  assert.deepEqual([old.interviewUsed, old.interviewStatus, old.confirmedBy], [true, 'completed', 'webhook'])
  assert.doesNotMatch(JSON.stringify(data), /secret\.pdf|never-send-me|objectKey|sessionId/)
})

test('22 Dec 2026: each row carries the payer name and the product; a full name from the account beats the Sera first name', async () => {
  const owner = await signIn(OWNER)
  let data = await (await payments(owner)).json()
  const nameOf = (id) => data.items.find((i) => i.orderId === id).name
  assert.deepEqual(data.items.map((i) => i.product), Array(4).fill('Meet Ai Sera interview'))
  // No account for a@x.test yet: the first name on the Sera session is all we know. Nobody else has one.
  assert.equal(nameOf('order_old'), 'Asha')
  assert.equal(nameOf('order_twice'), null)
  await signIn('a@x.test', 'Asha Verma')
  data = await (await payments(owner)).json()
  assert.equal(nameOf('order_old'), 'Asha Verma')
})
