// Browsing shared profiles: who is visible, what is shown, and the intro request (spec 0012 call 11).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

let app
let owner
let type
let biz
let reqRef
before(async () => {
  process.env.MARKETPLACE_TALENT_BROWSE = '1'
  app = await startTestApp({ llmCall: async () => ({ score: 81, tips: ['a', 'b', 'c'] }) })
  owner = await app.signIn('owner@app.test', 'Owner')
  type = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true }, orderBy: { slug: 'asc' } })
  biz = await app.signIn('biz@talent.test', 'Biz')
  const made = await biz.post('/me/business', { name: 'Talent Seekers', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  await owner.post(`/hr/employer-requests/${made.body.business.id}/status`, { version: made.body.business.version, to: 'approved' })
  reqRef = (await biz.post('/me/requirements', { title: 'Helper', description: 'Help in the shop.', workMode: 'remote', engagementTypeTagId: type.id })).body.requirement
})
after(() => {
  delete process.env.MARKETPLACE_TALENT_BROWSE
  return app.close()
})

test('browsing is closed unless the owner opens it', async () => {
  delete process.env.MARKETPLACE_TALENT_BROWSE
  const closed = await biz.get('/me/talent')
  assert.deepEqual([closed.status, closed.body.items.length, closed.body.comingSoon], [200, 0, true])
  assert.equal((await biz.post('/me/talent/intro', { opportunityId: reqRef.id, candidateProfileId: '00000000-0000-0000-0000-000000000000' })).status, 403)
  process.env.MARKETPLACE_TALENT_BROWSE = '1'
})

test('only people who switched on sharing are listed, and only coarse facts about them', async () => {
  const sharer = await app.candidate('share@talent.test', 'Secret Name', { share: true })
  await app.candidate('private@talent.test', 'Hidden Person', { share: false })
  await sharer.post('/me/assessment', { kind: 'candidate', answers: Array.from({ length: 5 }, (_, i) => `My honest answer ${i + 1}.`) })

  const list = await biz.get('/me/talent')
  assert.equal(list.status, 200)
  assert.equal(list.body.items.length, 1)
  const p = list.body.items[0]
  assert.equal(p.id, sharer.profileId)
  assert.equal(p.assessmentScore, 81)
  const text = JSON.stringify(list.body)
  for (const secret of ['Secret Name', 'share@talent.test', 'Hidden Person', 'private@talent.test', 'about', 'resume']) assert.ok(!text.includes(secret), `${secret} must not appear`)

  // Withdrawing the sharing consent removes the person at once.
  await app.prisma.consent.updateMany({ where: { userId: sharer.id, purpose: 'share_with_employers' }, data: { withdrawnAt: new Date() } })
  assert.equal((await biz.get('/me/talent')).body.items.length, 0)
  await app.prisma.consent.updateMany({ where: { userId: sharer.id, purpose: 'share_with_employers' }, data: { withdrawnAt: null } })
})

test('filters by availability and rejects odd input', async () => {
  const none = await biz.get('/me/talent?availability=not_available')
  assert.equal(none.status, 200)
  assert.equal(none.body.items.length, 0)
  assert.equal((await biz.get('/me/talent?availability=whenever')).status, 422)
  assert.equal((await biz.get('/me/talent?skill=A%20B')).status, 422)
})

test('only approved businesses browse; candidates, pending businesses and guests cannot', async () => {
  const cand = await app.candidate('c@talent.test', 'Cee', { share: true })
  assert.equal((await cand.get('/me/talent')).status, 403)
  const pending = await app.signIn('pend@talent.test')
  await pending.post('/me/business', { name: 'Pending Talent Co', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  assert.equal((await pending.get('/me/talent')).status, 403)
  assert.equal((await app.guest('/me/talent')).status, 401)
})

test('an intro request creates a shortlisted application for HR, once, only for a person who shares', async () => {
  const sharer = await app.candidate('intro@talent.test', 'Intro Person', { share: true })
  const ok = await biz.post('/me/talent/intro', { opportunityId: reqRef.id, candidateProfileId: sharer.profileId })
  assert.equal(ok.status, 201)
  assert.equal(ok.body.intro.status, 'shortlisted')
  const row = await app.prisma.application.findUnique({ where: { id: ok.body.intro.id } })
  assert.equal(row.origin, 'employer_requested')
  assert.equal((await biz.post('/me/talent/intro', { opportunityId: reqRef.id, candidateProfileId: sharer.profileId })).status, 409)

  const private_ = await app.candidate('priv2@talent.test', 'Priv', { share: false })
  assert.equal((await biz.post('/me/talent/intro', { opportunityId: reqRef.id, candidateProfileId: private_.profileId })).status, 404)

  // Another business cannot use this business's requirement.
  const other = await app.signIn('other@talent.test')
  const made = await other.post('/me/business', { name: 'Other Seekers', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  await owner.post(`/hr/employer-requests/${made.body.business.id}/status`, { version: made.body.business.version, to: 'approved' })
  assert.equal((await other.post('/me/talent/intro', { opportunityId: reqRef.id, candidateProfileId: sharer.profileId })).status, 404)
})
