// Spec 0009 over real HTTP: intake, the JD download, job status moves and the HR only guard, against PGlite.
// Storage and the model are in memory fakes passed to the handler; nothing reaches R2 or OpenAI.
// Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { createTestDb } from '../db/testDb.js'
import { createMarketplaceHandler, MARKETPLACE_PREFIX } from '../marketplace.js'
import { MOCK_GOOGLE_TOKEN } from '../../netlify/lib/seraLogin/index.js'

const ORIGIN = 'http://localhost:5173'
const OWNER = 'owner@hrroutes.test'
const ENV = { SITE_ORIGINS: ORIGIN, MARKETPLACE_SESSION_SECRET: 'y'.repeat(48), SERA_ALLOW_MOCK_LOGIN: '1', MARKETPLACE_OWNER_EMAILS: OWNER }

const objects = new Map()
const storage = {
  bucket: 'test',
  put: async (k, b) => void objects.set(k, Buffer.from(b)),
  get: async (k) => objects.get(k),
  remove: async (k) => void objects.delete(k),
}
const model = async () => ({
  title: 'Store cashier', companyName: null, description: 'Billing at the counter.', responsibilities: null, qualifications: null,
  engagementType: 'Full time', workMode: 'on_site', city: null, payMinRupees: null, payMaxRupees: null, payUnit: null, openings: 1,
  startDate: null, applyBy: null, durationValue: null, durationUnit: null, experienceMinYears: null, workHours: null, perks: null,
  skills: [], notes: [],
})

let t
let server
let base
before(async () => {
  process.env.MARKETPLACE_OWNER_EMAILS = OWNER
  t = await createTestDb()
  const handle = createMarketplaceHandler({ db: { getClient: async () => t.prisma }, sendJson: () => assert.fail('real responses only'), env: ENV, log: () => {}, storage, llmCall: model })
  server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://x').pathname
    if (pathname.startsWith(MARKETPLACE_PREFIX)) return handle(req, res, pathname)
    res.writeHead(404).end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  await new Promise((r) => server?.close(r))
  await t?.close()
})

/** Keeps the session cookie and sends the site Origin and header on writes. */
function browser() {
  let cookie = ''
  return {
    async call(method, path, { json, raw, type = 'application/octet-stream', headers = {} } = {}) {
      const h = { ...headers }
      if (cookie) h.cookie = cookie
      if (method !== 'GET') Object.assign(h, { origin: ORIGIN, 'x-yzi-client': 'web' })
      let body
      if (json) {
        h['content-type'] = 'application/json'
        body = JSON.stringify(json)
      } else if (raw !== undefined) {
        h['content-type'] = type
        body = raw
      }
      const res = await fetch(base + path, { method, headers: h, body })
      const set = res.headers.get('set-cookie')
      if (set) {
        const [pair] = set.split(';')
        cookie = pair.endsWith('=') ? '' : pair
      }
      const buf = Buffer.from(await res.arrayBuffer())
      let data = buf
      try {
        data = JSON.parse(buf.toString('utf8'))
      } catch {
        /* a file */
      }
      return { status: res.status, data, headers: res.headers }
    },
    signIn(email, name = 'Asha') {
      return this.call('POST', '/api/marketplace/auth/google', { json: { accessToken: MOCK_GOOGLE_TOKEN, mockEmail: email, mockName: name } })
    },
  }
}

let ownerB
async function owner() {
  if (ownerB) return ownerB
  ownerB = browser()
  assert.equal((await ownerB.signIn(OWNER, 'Owner')).status, 200)
  return ownerB
}

test('AC-1, AC-2: a paste drafts and is stored; a renamed or empty file is refused and stores nothing', async () => {
  const hr = await owner()
  const paste = await hr.call('POST', '/api/marketplace/hr/intake/draft', { raw: 'Store cashier\nBilling at the counter in Pune.', type: 'text/plain' })
  assert.equal(paste.status, 200)
  assert.equal(paste.data.aiOk, true)
  assert.equal(paste.data.draft.title, 'Store cashier')
  assert.ok(objects.has(`marketplace/jd/${paste.data.fileId}.txt`))

  const stored = objects.size
  const exe = await hr.call('POST', '/api/marketplace/hr/intake/draft', { raw: Buffer.from([0x4d, 0x5a, 0x90, 0x00]), headers: { 'x-file-name': 'jd.pdf' } })
  assert.deepEqual([exe.status, exe.data.error], [415, 'unsupported_type'])
  const empty = await hr.call('POST', '/api/marketplace/hr/intake/draft', { raw: Buffer.alloc(0), headers: { 'x-file-name': 'jd.txt' } })
  assert.deepEqual([empty.status, empty.data.error], [422, 'empty'])
  assert.equal(objects.size, stored, 'a refused upload is never stored')
})

test('AC-1: the JD downloads as an attachment with a safe name; unknown ids are 404', async () => {
  const hr = await owner()
  const paste = await hr.call('POST', '/api/marketplace/hr/intake/draft', { raw: 'Picker\nWarehouse work.', type: 'text/plain' })
  const id = paste.data.fileId
  const r = await hr.call('GET', `/api/marketplace/hr/intake/files/${id}`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'application/octet-stream')
  assert.equal(r.headers.get('content-disposition'), `attachment; filename="JD-${id.slice(0, 8)}.txt"`)
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
  assert.match(r.headers.get('cache-control') ?? '', /no-store/)
  assert.equal(r.data.toString('utf8'), 'Picker\nWarehouse work.')
  assert.equal((await hr.call('GET', `/api/marketplace/hr/intake/files/${randomUUID()}`)).status, 404)
})

test('AC-7, AC-10: a draft is saved hidden; the status route reads only version, to and reason', async () => {
  const hr = await owner()
  const type = (await hr.call('GET', '/api/marketplace/hr/tags?kind=engagement_type')).data.items.find((x) => x.label === 'Full time')
  const body = { title: 'Route draft', description: 'x', engagementTypeTagId: type.id, workMode: 'remote', status: 'draft', employer: { name: 'Route Co' } }
  assert.equal((await hr.call('POST', '/api/marketplace/hr/jobs', { json: { ...body, visible: true } })).status, 422, 'a draft may not be saved visible')
  const created = await hr.call('POST', '/api/marketplace/hr/jobs', { json: body })
  assert.equal(created.status, 201)
  const job = created.data.job
  assert.deepEqual([job.status, job.visible, job.active], ['draft', false, true])

  // Extra fields (an override, switches) are ignored: only the move happens.
  const moved = await hr.call('POST', `/api/marketplace/hr/jobs/${job.ref}/status`, { json: { version: job.version, to: 'open', force: true, visible: true, active: false } })
  assert.equal(moved.status, 200)
  assert.deepEqual([moved.data.job.status, moved.data.job.visible, moved.data.job.active], ['open', false, true])

  const stale = await hr.call('POST', `/api/marketplace/hr/jobs/${job.ref}/status`, { json: { version: job.version, to: 'paused' } })
  assert.deepEqual([stale.status, stale.data.error], [409, 'stale_version'])
  const noReason = await hr.call('POST', `/api/marketplace/hr/jobs/${job.ref}/status`, { json: { version: moved.data.job.version, to: 'closed' } })
  assert.deepEqual([noReason.status, noReason.data.error], [422, 'reason_required'])
  const history = await hr.call('GET', `/api/marketplace/hr/jobs/${job.ref}/history`)
  assert.equal(history.status, 200)
  assert.equal(history.data.items[0].field, 'status')
  assert.equal(history.data.items[0].newValue, 'open')
})

test('AC-14: every spec 0009 HR route answers 401 to guests and 403 to candidates', async () => {
  const guest = browser()
  const candidate = browser()
  assert.equal((await candidate.signIn('candidate@hrroutes.test', 'Ravi')).status, 200)
  const id = randomUUID()
  const routes = [
    ['POST', '/api/marketplace/hr/intake/draft', { raw: 'x', type: 'text/plain' }],
    ['GET', `/api/marketplace/hr/intake/files/${id}`],
    ['GET', '/api/marketplace/hr/employers?q=Ro'],
    ['POST', '/api/marketplace/hr/jobs/1001/status', { json: { version: 1, to: 'open' } }],
    ['GET', '/api/marketplace/hr/jobs/1001/history'],
    ['GET', '/api/marketplace/hr/applications'],
    ['GET', `/api/marketplace/hr/applications/${id}`],
    ['GET', '/api/marketplace/hr/attention'],
  ]
  for (const [method, path, opts] of routes) {
    assert.equal((await guest.call(method, path, opts)).status, 401, `${method} ${path} as a guest`)
    assert.equal((await candidate.call(method, path, opts)).status, 403, `${method} ${path} as a candidate`)
  }
})
