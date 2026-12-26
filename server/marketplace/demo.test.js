// Demo accounts and the domain owner entry: a typed demo email signs in, nothing else does, and a demo
// account can never be HR, admin or owner or reach real people.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { DEMO_ACCOUNTS } from '../../netlify/lib/marketplace/demoAccounts.js'
import { isOwnerEmail, parseOwnerEmails } from '../db/viewer.js'

let app
before(async () => {
  app = await startTestApp()
  app.env.MARKETPLACE_DEMO_LOGIN = '1'
})
after(() => app.close())

test('an owner entry can be a whole domain', () => {
  const owners = parseOwnerEmails('boss@a.test, @youngzoneindia.com')
  assert.ok(isOwnerEmail(owners, 'Anyone@YoungZoneIndia.com'))
  assert.ok(isOwnerEmail(owners, 'boss@a.test'))
  assert.equal(isOwnerEmail(owners, 'x@youngzoneindia.com.evil.test'), false)
  assert.equal(isOwnerEmail(owners, 'x@notyoungzoneindia.com'), false)
  assert.equal(isOwnerEmail(owners, 'other@a.test'), false)
})

test('only the listed demo emails sign in, and they are never staff', async () => {
  assert.equal((await app.guest('/auth/demo')).body.enabled, true)
  assert.equal((await app.demoSignIn('someone@gmail.com')).status, 401)
  assert.equal((await app.demoSignIn('owner@demo.yziworks.com')).status, 401, 'an address in the demo domain that is not listed')
  for (const a of DEMO_ACCOUNTS) {
    const who = await app.demoSignIn(a.email.toUpperCase())
    assert.equal(who.status, 200, a.email)
    const me = who.body.user
    assert.ok(!me.roles?.admin && !me.roles?.owner && !me.roles?.hr, 'no staff rights')
    assert.equal((await who.get('/hr/jobs')).status, 403)
    assert.equal((await who.get('/hr/alerts')).status, 403)
  }
})

test('the demo candidate has a ready profile, the demo business is approved, and neither reaches real people', async () => {
  const cand = await app.demoSignIn(DEMO_ACCOUNTS[0].email)
  const profile = await cand.get('/me/profile')
  assert.equal(profile.status, 200)
  const owner = await app.signIn('owner@app.test', 'Owner')
  const type0 = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true } })
  const made = await owner.post('/hr/jobs', { title: 'Cashier', description: 'Work at the counter.', engagementTypeTagId: type0.id, workMode: 'remote', visible: true, companyName: 'Real Co' })
  assert.equal(made.status, 201)
  const apply = await cand.post(`/jobs/${made.body.ref ?? made.body.job.ref}/apply`, {})
  assert.deepEqual([apply.status, apply.body.error], [403, 'demo_account'])

  const biz = await app.demoSignIn(DEMO_ACCOUNTS[2].email)
  const me = biz.body.user
  assert.equal(me.employer?.status, 'approved')
  const type = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true } })
  const sent = await biz.post('/me/requirements', { title: 'Helper', description: 'Help in the shop.', workMode: 'remote', engagementTypeTagId: type.id })
  assert.equal(sent.status, 403)
  assert.equal(sent.body.error, 'demo_account')

  // Everything else that writes is refused too (résumé, profile, consent, business details), sign out is not.
  for (const [method, path] of [['PUT', '/me/profile'], ['PUT', '/me/resume'], ['DELETE', '/me/resume'], ['PUT', '/me/consents'], ['PUT', '/me/business'], ['POST', '/me/assessment'], ['PUT', '/me/availability']]) {
    const r = await cand.call(method, path, {})
    assert.deepEqual([path, r.status, r.body?.error], [path, 403, 'demo_account'])
  }
  assert.equal((await cand.post('/auth/signout')).status, 200)
})

test('with the switch off the demo sign in does not exist', async () => {
  delete app.env.MARKETPLACE_DEMO_LOGIN
  assert.equal((await app.guest('/auth/demo')).body.enabled, false)
  assert.equal((await app.demoSignIn(DEMO_ACCOUNTS[0].email)).status, 404)
  app.env.MARKETPLACE_DEMO_LOGIN = '1'
})
