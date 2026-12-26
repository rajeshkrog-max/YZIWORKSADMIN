// A business's team (spec 0014): the owner invites colleagues by email, an invited person counts only once Google proved
// their email, a typed email never opens someone else's business, and nobody else can manage the team.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { resolveViewer } from '../db/viewer.js'

let app
before(async () => {
  app = await startTestApp()
})
after(() => app.close())

async function approvedBusiness(ownerEmail, name) {
  const owner = await app.signIn('owner@app.test', 'Owner')
  const raj = await app.signIn(ownerEmail, 'Raj')
  const { body } = await raj.post('/me/business', { name, contactPhone: '9876543210', msg91Token: 'mock-otp' })
  const row = (await owner.get('/hr/employer-requests?status=pending')).body.items.find((e) => e.id === body.business.id)
  assert.equal((await owner.post(`/hr/employer-requests/${row.id}/status`, { version: row.version, to: 'approved' })).status, 200)
  return raj
}

test('the owner adds a colleague by email, who joins on their first Google sign in', async () => {
  const raj = await approvedBusiness('team-raj@biz.test', 'Team Foods')
  const added = await raj.post('/me/business/team', { email: 'Asha@Team.test' })
  assert.deepEqual([added.status, added.body.email], [201, 'asha@team.test'])

  let team = (await raj.get('/me/business/team')).body
  assert.equal(team.canManage, true)
  assert.deepEqual(team.items.map((m) => [m.email, m.role, m.waiting]), [['team-raj@biz.test', 'owner', false], ['asha@team.test', 'member', true]])

  // Her first Google sign in proves the email, and she is on the business.
  const asha = await app.signIn('asha@team.test', 'Asha')
  const mine = await asha.get('/me/business/team')
  assert.equal(mine.status, 200)
  assert.equal(mine.body.canManage, false)
  assert.equal((await asha.get('/me')).body.user.employer.status, 'approved')
  team = (await raj.get('/me/business/team')).body
  assert.equal(team.items.find((m) => m.email === 'asha@team.test').waiting, false)

  // A member reads the team but cannot change it.
  assert.equal((await asha.post('/me/business/team', { email: 'x@team.test' })).status, 403)
  const rajId = team.items.find((m) => m.role === 'owner').userId
  assert.equal((await asha.call('DELETE', `/me/business/team/${rajId}`)).status, 403)

  // The owner removes her; the business is gone from her account at once.
  const ashaId = team.items.find((m) => m.email === 'asha@team.test').userId
  assert.equal((await raj.call('DELETE', `/me/business/team/${ashaId}`)).status, 200)
  assert.equal((await asha.get('/me/business/team')).status, 404)
  assert.equal((await raj.call('DELETE', `/me/business/team/${rajId}`)).status, 409, 'the owner cannot be removed')
})

test('an invited address typed in (not proved by Google) does not open the business', async () => {
  const raj = await approvedBusiness('team-raj2@biz.test', 'Typed Guard Foods')
  await raj.post('/me/business/team', { email: 'victim@team.test' })
  const user = await app.prisma.user.findUnique({ where: { email: 'victim@team.test' } })
  assert.equal(user.emailVerifiedAt, null)
  const viewer = await resolveViewer(app.prisma, { userId: user.id, issuedAt: Date.now(), method: 'phone' })
  assert.deepEqual([viewer.employerIds.length, viewer.approvedEmployerIds.length], [0, 0])
})

test('bad emails, someone who already has a business, and no business at all are refused', async () => {
  const raj = await approvedBusiness('team-raj3@biz.test', 'Refuse Foods')
  assert.equal((await raj.post('/me/business/team', { email: 'not an email' })).status, 422)
  const other = await approvedBusiness('team-other@biz.test', 'Other Foods')
  const taken = await raj.post('/me/business/team', { email: 'team-other@biz.test' })
  assert.deepEqual([taken.status, taken.body.error], [409, 'already_has_business'])
  assert.equal((await raj.post('/me/business/team', { email: 'team-other@biz.test' })).status, 409)
  const nobody = await app.signIn('nobiz@team.test', 'No')
  assert.equal((await nobody.get('/me/business/team')).status, 404)
  assert.equal((await nobody.post('/me/business/team', { email: 'a@team.test' })).status, 404)
  assert.ok(other)
})
