// The résumé file name over real HTTP (the X-File-Name header), and `me.emailVerified`, which For Businesses
// uses to ask a WhatsApp sign in for Google first. Developer mocks only, against PGlite.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createTestDb } from '../db/testDb.js'
import { createMarketplaceHandler } from '../marketplace.js'
import { MOCK_GOOGLE_TOKEN } from '../../netlify/lib/seraLogin/index.js'

const ORIGIN = 'http://localhost:5173'
const objects = new Map()
const storage = {
  bucket: 'test-bucket',
  put: async (key, body) => void objects.set(key, Buffer.from(body)),
  get: async (key) => objects.get(key),
  remove: async (key) => void objects.delete(key),
}

let t
let server
let base
before(async () => {
  t = await createTestDb()
  const env = { SITE_ORIGINS: ORIGIN, MARKETPLACE_SESSION_SECRET: 'n'.repeat(48), SERA_ALLOW_MOCK_LOGIN: '1' }
  const handle = createMarketplaceHandler({ db: { getClient: async () => t.prisma }, sendJson: () => assert.fail('real responses only'), env, log: () => {}, storage })
  server = http.createServer((req, res) => handle(req, res, new URL(req.url, 'http://x').pathname))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}/api/marketplace`
})
after(async () => {
  await new Promise((r) => server?.close(r))
  await t?.close()
})

let cookie = ''
async function call(method, path, { json, raw, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...headers,
      cookie,
      origin: ORIGIN,
      'x-yzi-client': 'web',
      'content-type': raw ? 'application/octet-stream' : 'application/json',
    },
    body: raw ?? (json ? JSON.stringify(json) : undefined),
  })
  const set = res.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  return { status: res.status, body: await res.json() }
}

test('me.emailVerified is false after a WhatsApp sign in and true after Google', async () => {
  const typed = await call('POST', '/auth/email', { json: { email: 'name@files.test', name: 'Asha', phone: '9000000011', msg91Token: 'mock-otp' } })
  assert.equal(typed.status, 200)
  assert.equal(typed.body.user.emailVerified, false)
  assert.equal((await call('GET', '/me')).body.user.emailVerified, false)

  const google = await call('POST', '/auth/google', { json: { accessToken: MOCK_GOOGLE_TOKEN, mockEmail: 'name@files.test', mockName: 'Asha', phoneAction: 'remove' } })
  assert.equal(google.status, 200)
  assert.equal(google.body.user.emailVerified, true)
})

test('the X-File-Name header names the résumé; a broken one stores no name and still uploads', async () => {
  const type = (await call('GET', '/tags?kind=engagement_type')).body.items[0].id
  const saved = await call('PUT', '/me/profile', {
    json: { name: 'Asha', birthDate: '2000-01-01', workMode: 'remote', engagementTypeTagIds: [type], skillTagIds: [], availability: 'available_now', consentProfile: true },
  })
  assert.equal(saved.status, 200)
  const pdf = Buffer.from('%PDF-1.4\nx\n%%EOF')

  const named = await call('PUT', '/me/resume', { raw: pdf, headers: { 'x-file-name': encodeURIComponent('Asha CV — 2026.pdf') } })
  assert.equal(named.status, 200)
  assert.equal(named.body.resume.fileName, 'Asha CV — 2026.pdf')
  assert.equal((await call('GET', '/me/profile')).body.resume.fileName, 'Asha CV — 2026.pdf')

  const broken = await call('PUT', '/me/resume', { raw: pdf, headers: { 'x-file-name': '%E0%A4' } })
  assert.equal(broken.status, 200)
  assert.equal(broken.body.resume.fileName, null)
})
