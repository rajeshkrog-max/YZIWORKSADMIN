// Spec 0013 AC-10, AC-11 (and AC-12, AC-13 for roles): link a Google account to a WhatsApp or typed email account.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { linkGoogleAccount, signInWithTypedEmail } from '../db/users.js'
import { MOCK_GOOGLE_TOKEN } from '../../netlify/lib/seraLogin/index.js'

const ORIGIN = 'http://localhost:5173'
let app
let n = 0
before(async () => {
  app = await startTestApp()
})
after(() => app.close())

/** A person who joined by WhatsApp and a typed email: { id, call } with their cookie. */
async function typedPerson(email, phone) {
  n += 1
  const res = await fetch(`${app.base}/api/marketplace/auth/email`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/json', 'x-forwarded-for': `10.7.0.${n}` },
    body: JSON.stringify({ email, name: 'Typed Person', phone, msg91Token: 'mock-otp' }),
  })
  assert.equal(res.status, 200)
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const user = await app.prisma.user.findUnique({ where: { email } })
  const call = async (method, path, body) => {
    const r = await fetch(`${app.base}/api/marketplace${path}`, {
      method,
      headers: { cookie, origin: ORIGIN, 'x-yzi-client': 'web', 'x-forwarded-for': `10.7.1.${n}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    return { status: r.status, body: await r.json().catch(() => null), setCookie: r.headers.get('set-cookie') }
  }
  return { id: user.id, email, call }
}
const link = (p, googleEmail, extra = {}) => p.call('POST', '/me/google', { accessToken: MOCK_GOOGLE_TOKEN, mockEmail: googleEmail, mockName: 'Linked', msg91Token: 'mock-otp', ...extra })

test('AC-10: a WhatsApp account links a different Gmail; the Google email becomes the account email', async () => {
  const p = await typedPerson('first@typed.test', '9800000001')
  const before = (await p.call('GET', '/me')).body.user
  assert.deepEqual([before.emailVerified, before.phone], [false, '+919800000001'], '/me gives the person their own number for the code step')
  const done = await link(p, 'second@gmail.test')
  assert.equal(done.status, 200)
  assert.deepEqual([done.body.user.id, done.body.user.email, done.body.user.emailVerified], [p.id, 'second@gmail.test', true])
  const row = await app.prisma.user.findUnique({ where: { id: p.id } })
  assert.equal(row.googleSub, 'mock-second@gmail.test')
  assert.equal(row.phone, '+919800000001', 'the phone stays')
  // Google sign in with that Gmail now opens the same account.
  const again = await app.signIn('second@gmail.test')
  assert.equal(again.id, p.id)
  // Linking twice is refused.
  assert.equal((await link(await typedPerson('x@typed.test', '9800000009'), 'second@gmail.test')).body.error, 'google_in_use')
  const linkedAlready = await link({ ...again }, 'third@gmail.test')
  assert.deepEqual([linkedAlready.status, linkedAlready.body.error], [409, 'already_linked'])
})

test('AC-11: refused, with nothing changed, when the Google account or email belongs to someone else', async () => {
  await app.signIn('taken@gmail.test')
  const p = await typedPerson('own@typed.test', '9800000002')
  const refused = await link(p, 'taken@gmail.test')
  assert.deepEqual([refused.status, refused.body.error], [409, 'google_in_use'])
  const row = await app.prisma.user.findUnique({ where: { id: p.id } })
  assert.deepEqual([row.email, row.googleSub, row.emailVerifiedAt], ['own@typed.test', null, null])
})

test('AC-10: a fresh WhatsApp code is needed, guests cannot link, and an account with no phone cannot', async () => {
  const p = await typedPerson('code@typed.test', '9800000003')
  const noCode = await link(p, 'code@gmail.test', { msg91Token: undefined })
  assert.ok([422, 503].includes(noCode.status))
  assert.equal((await app.prisma.user.findUnique({ where: { id: p.id } })).googleSub, null)
  const guest = await fetch(`${app.base}/api/marketplace/me/google`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/json' },
    body: JSON.stringify({ accessToken: MOCK_GOOGLE_TOKEN, mockEmail: 'g@gmail.test', msg91Token: 'mock-otp' }),
  })
  assert.equal(guest.status, 401)
  const noPhone = await app.signIn('nophone@gmail.test')
  await app.prisma.user.update({ where: { id: noPhone.id }, data: { googleSub: null, emailVerifiedAt: null } })
  const res = await link(noPhone, 'nophone-new@gmail.test')
  assert.deepEqual([res.status, res.body.error], [422, 'phone_missing'])
})

test('AC-11: a Sera report made with Google on the old email blocks linking another Gmail', async () => {
  const p = await typedPerson('report@typed.test', '9800000004')
  const viewer = { userId: p.id }
  const args = { email: 'report-new@gmail.test', emailVerified: true, googleSub: 'g-report', msg91Verified: true }
  await assert.rejects(linkGoogleAccount(app.prisma, viewer, { ...args, oldEmailHasGoogleReport: true }), (e) => e.body?.error === 'sera_report_on_old_email')
  assert.equal((await app.prisma.user.findUnique({ where: { id: p.id } })).googleSub, null)
  // Linking the same email is not affected: nothing sits on a different address.
  const same = await linkGoogleAccount(app.prisma, viewer, { ...args, email: 'report@typed.test', oldEmailHasGoogleReport: true })
  assert.equal(same.user.email, 'report@typed.test')
  assert.ok(same.user.emailVerifiedAt)
})

test('AC-12, AC-13: an invited email opens by typed email without rights; a stranger cannot move the role to another Gmail', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  assert.equal((await owner.post('/hr/team', { email: 'invited@yzi.test', role: 'hr' })).status, 201)
  const waiting = (await owner.get('/hr/team')).body.items.find((g) => g.email === 'invited@yzi.test')
  assert.equal(waiting.emailVerified, false)
  // Someone types the invited address with their own phone: an account, but no rights.
  const stranger = await typedPerson('invited@yzi.test', '9800000005')
  assert.equal(stranger.id, waiting.userId)
  const me = (await stranger.call('GET', '/me')).body.user
  assert.deepEqual([me.roles.hr, me.emailVerified], [false, false])
  assert.equal((await stranger.call('GET', '/hr/jobs')).status, 403)
  // They cannot attach their own Gmail to pick up the role.
  const moved = await link(stranger, 'attacker@gmail.test')
  assert.deepEqual([moved.status, moved.body.error], [409, 'role_needs_same_email'])
  // The invited person's own Google account (same email) works, and HR starts at once.
  const real = await link(stranger, 'invited@yzi.test')
  assert.equal(real.status, 200)
  assert.deepEqual([real.body.user.roles.hr, real.body.user.emailVerified], [true, true])
})

test('a typed email sign in is unchanged for ordinary accounts', async () => {
  const typed = await signInWithTypedEmail(app.prisma, { email: 'plain@typed.test', name: 'Plain', phone: '+919800000006', msg91Verified: true })
  assert.equal(typed.created, true)
})
