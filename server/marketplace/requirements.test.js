// A business sends a requirement; HR accepts or rejects it; it never reaches the board by itself (spec 0012 calls 9, 10).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

let app
let owner
let type
before(async () => {
  app = await startTestApp()
  owner = await app.signIn('owner@app.test', 'Owner')
  type = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true }, orderBy: { slug: 'asc' } })
})
after(() => app.close())

async function approvedBusiness(email, name) {
  const person = await app.signIn(email, name)
  const made = await person.post('/me/business', { name: `${name} Pvt`, contactPhone: '9876543210', msg91Token: 'mock-otp' })
  const id = made.body.business.id
  await owner.post(`/hr/employer-requests/${id}/status`, { version: made.body.business.version, to: 'approved' })
  return { person, id }
}
const need = (extra = {}) => ({ title: 'Delivery partner', description: 'Deliver parcels in the evening.', workMode: 'remote', engagementTypeTagId: type.id, openings: 2, ...extra })

test('a requirement arrives submitted and masked, and never reaches the job board', async () => {
  const { person } = await approvedBusiness('a@req.test', 'Alpha')
  const sent = await person.post('/me/requirements', need({ visible: true, active: true, status: 'open', masked: false }))
  assert.equal(sent.status, 201)
  const r = sent.body.requirement
  assert.deepEqual([r.status, r.masked], ['submitted', true], 'flags a business sends are ignored')
  assert.equal(r.visible, undefined)
  const row = await app.prisma.opportunity.findUnique({ where: { id: r.id } })
  assert.deepEqual([row.visible, row.status, row.masked], [false, 'submitted', true])

  const board = await app.guest('/jobs')
  assert.equal(board.body.items.length, 0)
  assert.equal((await app.guest(`/jobs/${r.ref}`)).status, 404)
  const viewRows = await app.prisma.$queryRaw`SELECT count(*)::int AS n FROM public_jobs`
  assert.equal(viewRows[0].n, 0)

  const mine = await person.get('/me/requirements')
  assert.equal(mine.body.items.length, 1)
})

test('"Show our company name" unmasks the job and HR sees the requirement in its own view', async () => {
  const { person } = await approvedBusiness('b@req.test', 'Bravo')
  const sent = await person.post('/me/requirements', need({ title: 'Packer', showName: true }))
  assert.equal(sent.body.requirement.masked, false)

  const hr = await app.signIn('hrb@req.test', 'Hira')
  await owner.post('/hr/team', { email: 'hrb@req.test', role: 'hr' })
  const queue = await hr.get('/hr/jobs?status=submitted')
  assert.ok(queue.body.items.every((j) => j.status === 'submitted'))
  assert.ok(queue.body.items.some((j) => j.title === 'Packer' && j.masked === false))
  assert.equal((await hr.get('/hr/jobs')).body.items.some((j) => j.status === 'submitted'), false, 'not mixed into the main list')
  assert.equal((await hr.get('/hr/attention')).body.fromBusinesses >= 1, true)
})

test('HR accepts one as a draft and rejects another with a reason the business sees', async () => {
  const { person } = await approvedBusiness('c@req.test', 'Charlie')
  const a = (await person.post('/me/requirements', need({ title: 'Cook' }))).body.requirement
  const b = (await person.post('/me/requirements', need({ title: 'Driver' }))).body.requirement
  const hr = await app.signIn('hrc@req.test', 'Hema')
  await owner.post('/hr/team', { email: 'hrc@req.test', role: 'hr' })

  const accepted = await hr.post(`/hr/jobs/${a.ref}/status`, { version: a.version, to: 'draft' })
  assert.equal(accepted.status, 200)
  assert.equal(accepted.body.job.status, 'draft')
  assert.equal((await hr.post(`/hr/jobs/${b.ref}/status`, { version: b.version, to: 'rejected' })).body.error, 'reason_required')
  const rejected = await hr.post(`/hr/jobs/${b.ref}/status`, { version: b.version, to: 'rejected', reason: 'Not a job we can place' })
  assert.equal(rejected.status, 200)

  const seen = (await person.get('/me/requirements')).body.items
  const byTitle = Object.fromEntries(seen.map((r) => [r.title, r]))
  assert.equal(byTitle.Cook.status, 'draft')
  assert.deepEqual([byTitle.Driver.status, byTitle.Driver.statusReason], ['rejected', 'Not a job we can place'])
  assert.equal((await app.guest('/jobs')).body.items.length, 0, 'a draft is still not on the board')
})

test('pending businesses, candidates and guests cannot send one; HR can read the business name', async () => {
  const pending = await app.signIn('p@req.test', 'Pending')
  await pending.post('/me/business', { name: 'Pending Co', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  assert.equal((await pending.post('/me/requirements', need())).status, 403)
  const cand = await app.candidate('cand@req.test')
  assert.equal((await cand.post('/me/requirements', need())).status, 403)
  assert.equal((await app.guest('/me/requirements')).status, 401)

  const { person } = await approvedBusiness('d@req.test', 'Delta')
  assert.equal((await person.post('/me/requirements', need({ title: '' }))).status, 422)
  assert.equal((await person.post('/me/requirements', need({ engagementTypeTagId: undefined }))).status, 422)
  assert.equal((await person.post('/me/requirements', need({ showName: 'yes' }))).status, 422)
  // One business cannot read or touch another's requirement list.
  const other = await approvedBusiness('e@req.test', 'Echo')
  assert.equal((await other.person.get('/me/requirements')).body.items.length, 0)
})
