// Spec 0013 AC-1 to AC-3 on the real route: the typed email check for new WhatsApp accounts. A fake resolver
// stands in for DNS; the check is switched on with MARKETPLACE_EMAIL_CHECK=1 (it is off in mock login mode).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { emailCheck } from './emailCheck.js'

let app
let n = 0
before(async () => {
  app = await startTestApp()
  app.env.MARKETPLACE_EMAIL_CHECK = '1'
})
after(() => app.close())

const code = (c) => Object.assign(new Error(c), { code: c })
const dnsWith = (known) => ({
  resolveMx: async (d) => {
    if (known === 'fault') throw code('ESERVFAIL')
    if (known.includes(d)) return [{ exchange: `mx.${d}`, priority: 10 }]
    throw code('ENOTFOUND')
  },
  resolve4: async () => {
    throw code('ENOTFOUND')
  },
  resolve6: async () => {
    throw code('ENOTFOUND')
  },
})

async function typedSignIn(email) {
  n += 1
  const res = await fetch(`${app.base}/api/marketplace/auth/email`, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'x-yzi-client': 'web', 'content-type': 'application/json', 'x-forwarded-for': `10.9.0.${n}` },
    body: JSON.stringify({ email, name: 'Test', phone: `98${String(10000000 + n)}`, msg91Token: 'mock-otp' }),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

test('AC-1: a new typed email on a made up or throwaway domain is refused and nothing is created', async () => {
  emailCheck.resolver = dnsWith(['college.edu.in'])
  const fake = await typedSignIn('someone@asdkjhqwe.com')
  assert.deepEqual([fake.status, fake.body.error, fake.body.reason], [422, 'email_domain', 'no_mail_server'])
  assert.match(fake.body.message, /can't receive mail/)
  const temp = await typedSignIn('someone@mailinator.com')
  assert.deepEqual([temp.status, temp.body.reason], [422, 'disposable'])
  assert.equal(await app.prisma.user.count({ where: { email: { in: ['someone@asdkjhqwe.com', 'someone@mailinator.com'] } } }), 0)
  const real = await typedSignIn('student@college.edu.in')
  assert.equal(real.status, 200)
})

test('AC-2: a DNS fault lets the email through', async () => {
  emailCheck.resolver = dnsWith('fault')
  assert.equal((await typedSignIn('someone@unreachable-dns.in')).status, 200)
})

test('AC-3: an existing account is never refused by the domain check', async () => {
  emailCheck.resolver = dnsWith([])
  await app.prisma.user.create({ data: { email: 'old@gone-domain.in', phone: '+919700000001' } })
  const res = await fetch(`${app.base}/api/marketplace/auth/email`, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'x-yzi-client': 'web', 'content-type': 'application/json', 'x-forwarded-for': '10.9.1.1' },
    body: JSON.stringify({ email: 'old@gone-domain.in', name: 'Old', phone: '9700000001', msg91Token: 'mock-otp' }),
  })
  assert.equal(res.status, 200)
})
