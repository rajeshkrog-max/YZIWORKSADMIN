// Spec 0007 over real HTTP: the router, the session cookie, the guards and the routes, against PGlite.
// Google and WhatsApp use the developer mocks (SERA_ALLOW_MOCK_LOGIN=1), never the real services.
// Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createTestDb } from '../db/testDb.js'
import { createMarketplaceHandler, MARKETPLACE_PREFIX } from '../marketplace.js'
import { grantRole } from '../db/admins.js'
import { createTag } from '../db/tags.js'
import { resolveViewer } from '../db/viewer.js'
import { MOCK_GOOGLE_TOKEN } from '../../netlify/lib/seraLogin/index.js'

const ORIGIN = 'http://localhost:5173'
const OWNER = 'owner@routes.test'
const ENV = {
  SITE_ORIGINS: ORIGIN,
  MARKETPLACE_SESSION_SECRET: 'x'.repeat(48),
  SERA_ALLOW_MOCK_LOGIN: '1',
  MARKETPLACE_OWNER_EMAILS: OWNER,
}

let t
let server
let base
before(async () => {
  process.env.MARKETPLACE_OWNER_EMAILS = OWNER
  t = await createTestDb()
  const handle = createMarketplaceHandler({ db: { getClient: async () => t.prisma }, sendJson: () => assert.fail('real responses only'), env: ENV, log: () => {} })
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

/** A tiny browser: keeps the session cookie, sends the site Origin and header on writes. */
function browser() {
  let cookie = ''
  return {
    get cookie() {
      return cookie
    },
    async call(method, path, { json, raw, headers = {}, origin = ORIGIN, client = 'web' } = {}) {
      const h = { ...headers }
      if (cookie) h.cookie = cookie
      if (method !== 'GET') {
        if (origin) h.origin = origin
        if (client) h['x-yzi-client'] = client
      }
      let body
      if (json) {
        h['content-type'] = 'application/json'
        body = JSON.stringify(json)
      } else if (raw) {
        h['content-type'] = 'application/octet-stream'
        body = raw
      }
      const res = await fetch(base + path, { method, headers: h, body })
      const set = res.headers.get('set-cookie')
      if (set) {
        const [pair] = set.split(';')
        cookie = pair.endsWith('=') ? '' : pair
      }
      const text = await res.text()
      let data = null
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
      return { status: res.status, data, headers: res.headers }
    },
    signIn(email, name = 'Asha') {
      return this.call('POST', '/api/marketplace/auth/google', { json: { accessToken: MOCK_GOOGLE_TOKEN, mockEmail: email, mockName: name } })
    },
  }
}

const HEADER = 'title,company_name,description,engagement_type,work_mode,city,masked'

test('AC-2, AC-23: sign in sets an HttpOnly cookie; writes need the site Origin and header', async () => {
  const b = browser()
  assert.equal((await b.call('POST', '/api/marketplace/auth/signout', { origin: 'https://evil.example' })).status, 403)
  assert.equal((await b.call('POST', '/api/marketplace/auth/signout', { origin: null })).status, 403)
  assert.equal((await b.call('POST', '/api/marketplace/auth/signout', { client: null })).status, 403)
  const res = await b.call('POST', '/api/marketplace/auth/google', {
    json: { accessToken: MOCK_GOOGLE_TOKEN, mockEmail: 'asha@routes.test', mockName: 'Asha' },
  })
  assert.equal(res.status, 200)
  assert.equal(res.data.user.email, 'asha@routes.test')
  assert.match(res.headers.get('set-cookie'), /^yzi_mp=.+; Max-Age=\d+; Path=\/; HttpOnly; SameSite=Lax$/)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.headers.get('vary'), 'Cookie')
  assert.equal((await b.call('GET', '/api/marketplace/me')).data.user.email, 'asha@routes.test')
  // A forged cookie is a guest, and is cleared.
  const forged = browser()
  const me = await forged.call('GET', '/api/marketplace/me', { headers: { cookie: `yzi_mp=${b.cookie.split('=')[1].slice(0, -2)}xx` } })
  assert.equal(me.data.user, null)
  await b.call('POST', '/api/marketplace/auth/signout')
  assert.equal((await b.call('GET', '/api/marketplace/me')).data.user, null)
})

test('AC-12, AC-1: /hr/ answers 401 then 403 for any method; owners manage the team', async () => {
  const guest = browser()
  for (const [m, p] of [['GET', '/api/marketplace/hr/jobs'], ['PATCH', '/api/marketplace/hr/jobs/1001'], ['DELETE', '/api/marketplace/hr/jobs/1001'], ['POST', '/api/marketplace/hr/jobs/import']]) {
    assert.equal((await guest.call(m, p, m === 'GET' ? {} : { json: {} })).status, 401, `${m} ${p}`)
  }
  const cand = browser()
  await cand.signIn('cand@routes.test')
  assert.equal((await cand.call('GET', '/api/marketplace/hr/jobs')).status, 403)
  assert.equal((await cand.call('DELETE', '/api/marketplace/hr/jobs/1001')).status, 403)

  const owner = browser()
  await owner.signIn(OWNER, 'Owner')
  const hrPerson = browser()
  await hrPerson.signIn('hr@routes.test', 'Harsha')
  assert.equal((await owner.call('POST', '/api/marketplace/hr/team', { json: { email: 'hr@routes.test', role: 'hr' } })).status, 201)
  assert.equal((await hrPerson.call('GET', '/api/marketplace/hr/jobs')).status, 200)
  assert.equal((await hrPerson.call('GET', '/api/marketplace/hr/team')).status, 403, 'HR cannot see the team')
  const team = await owner.call('GET', '/api/marketplace/hr/team')
  assert.ok(team.data.items.some((g) => g.email === 'hr@routes.test' && g.role === 'hr'))
  assert.equal((await hrPerson.call('GET', '/api/marketplace/me')).data.user.roles.hr, true)
})

test('AC-4 to AC-9, AC-14 to AC-20 over HTTP: import, switch on, guest board, sign in, apply, HR sees it', async () => {
  const owner = browser()
  await owner.signIn(OWNER, 'Owner')
  const hr = browser()
  await hr.signIn('hr2@routes.test', 'Hari')
  const ownerRow = await t.prisma.user.findUnique({ where: { email: OWNER } })
  await grantRole(t.prisma, await resolveViewer(t.prisma, { userId: ownerRow.id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) }), {
    email: 'hr2@routes.test',
    role: 'hr',
  })

  // Refused files.
  const empty = await hr.call('POST', '/api/marketplace/hr/jobs/import?name=a.csv', { raw: Buffer.alloc(0) })
  assert.deepEqual([empty.status, empty.data.error], [422, 'file_empty'])
  const missing = await hr.call('POST', '/api/marketplace/hr/jobs/import?name=a.csv', { raw: Buffer.from('title,company_name\nx,y\n') })
  assert.equal(missing.data.error, 'missing_headers')
  assert.match(missing.data.message, /description/)
  const big = await hr.call('POST', '/api/marketplace/hr/jobs/import?name=a.csv', { raw: Buffer.alloc(5 * 1024 * 1024 + 10, 0x41) })
  assert.deepEqual([big.status, big.data.error], [413, 'file_too_large'])

  // Seed Indore so the CSV row matches the official city list (spec 0011 AC-6).
  await createTag(t.prisma, await resolveViewer(t.prisma, { userId: ownerRow.id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) }), { kind: 'city', slug: 'indore', label: 'Indore', state: 'Madhya Pradesh' })
  const file = [HEADER, 'Delivery partner,Zoom Couriers,Deliver for Zoom Couriers,Part time,On site,Indore,Yes', 'Bad,Zoom Couriers,x,Gig,On site,Indore,'].join('\n')
  const imp = await hr.call('POST', '/api/marketplace/hr/jobs/import?name=jobs.xlsx', { raw: Buffer.from(file) })
  assert.equal(imp.status, 200)
  assert.deepEqual([imp.data.imported, imp.data.failed, imp.data.top[0].row], [1, 1, 3])
  const csvRes = await hr.call('GET', `/api/marketplace/hr/imports/${imp.data.runId}/errors.csv`)
  assert.match(csvRes.headers.get('content-disposition'), /jobs-errors\.csv/)

  const list = await hr.call('GET', '/api/marketplace/hr/jobs?q=delivery')
  const job = list.data.items[0]
  assert.deepEqual([job.visible, job.masked, job.companyName], [false, true, 'Zoom Couriers'])

  // Hidden: absent for guests.
  const guest = browser()
  assert.ok(!(await guest.call('GET', '/api/marketplace/jobs')).data.items.some((i) => i.ref === job.ref))
  assert.equal((await guest.call('GET', `/api/marketplace/jobs/${job.ref}`)).status, 404)

  // Non-remote Visible without PIN is refused (spec 0011 AC-5); with PIN it goes live masked.
  const noPin = await hr.call('PATCH', `/api/marketplace/hr/jobs/${job.ref}`, { json: { version: job.version, visible: true } })
  assert.deepEqual([noPin.status, noPin.data.error], [422, 'pin_required'])
  const on = await hr.call('PATCH', `/api/marketplace/hr/jobs/${job.ref}`, { json: { version: job.version, visible: true, pinCode: '452001' } })
  assert.equal(on.status, 200)
  const guestList = await guest.call('GET', '/api/marketplace/jobs')
  const card = guestList.data.items.find((i) => i.ref === job.ref)
  assert.equal(card.company, '********')
  const detail = await guest.call('GET', `/api/marketplace/jobs/${job.ref}-anything`)
  assert.equal(detail.data.job.description, 'Deliver for ********')
  assert.doesNotMatch(JSON.stringify(guestList.data) + JSON.stringify(detail.data), /zoom/i)

  // Apply needs a session; then details and consent; then it works and HR sees the applicant.
  assert.equal((await guest.call('POST', `/api/marketplace/jobs/${job.ref}/apply`, { json: {} })).status, 401)
  const cand = browser()
  await cand.signIn('cand2@routes.test', 'Kiran')
  const seen = await cand.call('GET', `/api/marketplace/jobs/${job.ref}`)
  assert.equal(seen.data.job.company, 'Zoom Couriers')
  assert.equal(seen.data.job.applied, false)
  // Spec 0008 AC-13: apply says what the profile lacks; the profile is saved first, then apply takes a note.
  const needs = await cand.call('POST', `/api/marketplace/jobs/${job.ref}/apply`, { json: {} })
  assert.deepEqual([needs.status, needs.data.error], [422, 'profile_required'])
  assert.deepEqual(needs.data.missing, ['birth_date', 'work_mode', 'pin_code', 'city', 'engagement_type', 'consent'])
  const types = await cand.call('GET', '/api/marketplace/tags?kind=engagement_type')
  assert.ok(types.data.items.length >= 10)
  const profile = { name: 'Kiran', workMode: 'remote', engagementTypeTagIds: [types.data.items[0].id], consentProfile: true }
  const young = await cand.call('PUT', '/api/marketplace/me/profile', { json: { ...profile, birthDate: '2012-05-05' } })
  assert.deepEqual([young.status, young.data.error], [422, 'age_rule'])
  assert.match(young.data.message, /18 or over/)
  const saved = await cand.call('PUT', '/api/marketplace/me/profile', { json: { ...profile, birthDate: '1999-05-05' } })
  assert.deepEqual([saved.status, saved.data.ready, saved.data.version], [200, true, 1])
  assert.equal((await cand.call('GET', '/api/marketplace/me')).data.user.profileReady, true)
  const ok = await cand.call('POST', `/api/marketplace/jobs/${job.ref}/apply`, { json: { note: 'Have a bike' } })
  assert.equal(ok.status, 201)
  assert.equal((await cand.call('GET', `/api/marketplace/jobs/${job.ref}`)).data.job.applied, true)
  assert.equal((await cand.call('POST', `/api/marketplace/jobs/${job.ref}/apply`, { json: {} })).status, 409)
  const applicants = await hr.call('GET', `/api/marketplace/hr/jobs/${job.ref}/applications`)
  assert.deepEqual([applicants.data.items[0].email, applicants.data.items[0].note], ['cand2@routes.test', 'Have a bike'])

  // Expired: Active off keeps it on the board, apply answers 403.
  const fresh = (await hr.call('GET', `/api/marketplace/hr/jobs/${job.ref}`)).data.job
  await hr.call('PATCH', `/api/marketplace/hr/jobs/${job.ref}`, { json: { version: fresh.version, active: false } })
  assert.equal((await guest.call('GET', `/api/marketplace/jobs/${job.ref}`)).data.job.expired, true)
  const other = browser()
  await other.signIn('cand3@routes.test', 'Lata')
  assert.equal((await other.call('POST', `/api/marketplace/jobs/${job.ref}/apply`, { json: { birthDate: '1990-01-01', consent: true } })).status, 403)
})
