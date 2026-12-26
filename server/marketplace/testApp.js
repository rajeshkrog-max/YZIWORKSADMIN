// Tests only: the marketplace over real HTTP on an in process database, with signed in people.
import assert from 'node:assert/strict'
import http from 'node:http'
import { createTestDb, makeReady } from '../db/testDb.js'
import { createMarketplaceHandler } from '../marketplace.js'
import { MOCK_GOOGLE_TOKEN } from '../../netlify/lib/seraLogin/index.js'

const ORIGIN = 'http://localhost:5173'

export async function startTestApp({ owner = 'owner@app.test', llmCall = null, storage = null } = {}) {
  process.env.MARKETPLACE_OWNER_EMAILS = owner
  const env = { SITE_ORIGINS: ORIGIN, MARKETPLACE_SESSION_SECRET: 's'.repeat(48), SERA_ALLOW_MOCK_LOGIN: '1', MARKETPLACE_OWNER_EMAILS: owner }
  const t = await createTestDb()
  const logs = []
  const handle = createMarketplaceHandler({
    db: { getClient: async () => t.prisma },
    sendJson: () => assert.fail('real responses only'),
    env,
    log: (...a) => logs.push(a.join(' ')),
    llmCall,
    storage,
  })
  const server = http.createServer((req, res) => handle(req, res, new URL(req.url, 'http://x').pathname))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`

  // Each person gets their own address so the per IP sign in limit stays out of the way.
  let people = 0
  /** Type a demo email (the demo sign in). → { status, body, call, get, post } with the session cookie kept. */
  async function demoSignIn(email) {
    people += 1
    const res = await fetch(`${base}/api/marketplace/auth/demo`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/json', 'x-forwarded-for': `10.2.${Math.floor(people / 250)}.${people % 250}` },
      body: JSON.stringify({ email }),
    })
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
    const body = await res.json().catch(() => null)
    const call = async (method, path, payload) => {
      const r = await fetch(`${base}/api/marketplace${path}`, {
        method,
        headers: { cookie, origin: ORIGIN, 'x-yzi-client': 'web', ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
      })
      return { status: r.status, body: await r.json().catch(() => null) }
    }
    return { status: res.status, body, call, get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b) }
  }

  async function signIn(email, name = 'Person') {
    people += 1
    const res = await fetch(`${base}/api/marketplace/auth/google`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/json', 'x-forwarded-for': `10.1.${Math.floor(people / 250)}.${people % 250}` },
      body: JSON.stringify({ accessToken: MOCK_GOOGLE_TOKEN, mockEmail: email, mockName: name }),
    })
    assert.equal(res.status, 200, `sign in ${email}`)
    const cookie = res.headers.get('set-cookie').split(';')[0]
    const user = await t.prisma.user.findUnique({ where: { email } })
    /** → { status, body } as this person. */
    const call = async (method, path, body) => {
      const r = await fetch(`${base}/api/marketplace${path}`, {
        method,
        headers: { cookie, origin: ORIGIN, 'x-yzi-client': 'web', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
      return { status: r.status, body: await r.json().catch(() => null) }
    }
    return {
      id: user.id,
      email,
      cookie,
      call,
      get: (path) => call('GET', path),
      post: (path, body = {}) => call('POST', path, body),
      put: (path, body = {}) => call('PUT', path, body),
      patch: (path, body = {}) => call('PATCH', path, body),
    }
  }

  /** A candidate who can apply: an adult with a ready profile and the profile consent. */
  async function candidate(email, name = 'Test Candidate', { share = false } = {}) {
    const person = await signIn(email, name)
    await t.prisma.user.update({ where: { id: person.id }, data: { birthDate: new Date('1998-05-05T00:00:00Z') } })
    const profile = await makeReady(t.prisma, person.id)
    if (share) await t.prisma.consent.create({ data: { userId: person.id, purpose: 'share_with_employers', policyVersion: 'test' } })
    return { ...person, profileId: profile.id }
  }

  const guest = async (path, { method = 'GET' } = {}) => {
    const r = await fetch(`${base}/api/marketplace${path}`, { method })
    const text = await r.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      // not JSON (the sitemap)
    }
    return { status: r.status, body, text }
  }

  return {
    t,
    env,
    base,
    demoSignIn,
    prisma: t.prisma,
    logs,
    signIn,
    candidate,
    guest,
    async close() {
      await new Promise((r) => server.close(r))
      await t.close()
    },
  }
}
