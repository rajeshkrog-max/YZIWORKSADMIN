// Placements, payment status and notes (spec 0006 AC-6, AC-8; spec 0012 calls 15 to 17).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

let app
let owner
let hr
let type
let biz
before(async () => {
  app = await startTestApp()
  owner = await app.signIn('owner@app.test', 'Owner')
  hr = await app.signIn('hr@ful.test', 'Hira')
  await owner.post('/hr/team', { email: 'hr@ful.test', role: 'hr' })
  type = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true }, orderBy: { slug: 'asc' } })
  biz = await app.signIn('biz@ful.test', 'Biz')
  const made = await biz.post('/me/business', { name: 'Fulfil Co', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  await owner.post(`/hr/employer-requests/${made.body.business.id}/status`, { version: made.body.business.version, to: 'approved' })
})
after(() => app.close())

/** A candidate with an application to one of Fulfil Co's jobs, moved to `to`. */
let n = 0
async function applicationAt(to, { share = true } = {}) {
  n += 1
  const cand = await app.candidate(`c${n}@ful.test`, `Candidate ${n}`, { share })
  const req = (await biz.post('/me/requirements', { title: `Job ${n}`, description: 'Work.', workMode: 'remote', engagementTypeTagId: type.id, payMinPaise: 2000000, payMaxPaise: 3000000, payUnit: 'month', startDate: '2027-01-10' })).body.requirement
  await hr.post(`/hr/jobs/${req.ref}/status`, { version: req.version, to: 'draft' })
  const job = await app.prisma.opportunity.update({ where: { id: req.id }, data: { status: 'open', visible: true, publishedAt: new Date() } })
  const applied = await cand.post(`/jobs/${job.ref}/apply`, { note: 'Hello', consent: true })
  assert.equal(applied.status, 201, JSON.stringify(applied.body))
  const row = await app.prisma.application.findFirst({ where: { opportunityId: job.id } })
  let version = row.version
  for (const step of to) {
    const r = await owner.post(`/hr/applications/${row.id}/status`, { version, to: step })
    assert.equal(r.status, 200, `${step}: ${JSON.stringify(r.body)}`)
    version = r.body.application.version
  }
  return { cand, appId: row.id, job }
}

test('an engagement comes only from a selected application, once, with pay and start copied from the job', async () => {
  const early = await applicationAt(['shortlisted'])
  const refused = await owner.post('/hr/engagements', { applicationId: early.appId })
  assert.deepEqual([refused.status, refused.body.error], [422, 'invalid_transition'])

  const ready = await applicationAt(['shortlisted', 'submitted_to_employer', 'selected'])
  const made = await owner.post('/hr/engagements', { applicationId: ready.appId })
  assert.equal(made.status, 201, JSON.stringify(made.body) + app.logs.slice(-2).join('|'))
  const e = made.body.engagement
  assert.deepEqual([e.status, e.paymentStatus, e.agreedPayPaise, e.agreedPayUnit, e.startDate], ['assigned', 'not_due', 2000000, 'month', '2027-01-10'])
  assert.equal((await owner.post('/hr/engagements', { applicationId: ready.appId })).body.error, 'engagement_exists')
  assert.equal((await hr.post('/hr/engagements', { applicationId: ready.appId })).status, 403, 'HR does not place people or touch money')
})

test('status moves follow the map; cancelling needs a reason and frees the application for a new placement', async () => {
  const { appId } = await applicationAt(['shortlisted', 'submitted_to_employer', 'selected'])
  let e = (await owner.post('/hr/engagements', { applicationId: appId })).body.engagement
  const skip = await owner.post(`/hr/engagements/${e.id}/status`, { version: e.version, to: 'completed' })
  assert.deepEqual([skip.status, skip.body.error], [422, 'invalid_transition'])
  for (const to of ['accepted', 'in_progress']) {
    const r = await owner.post(`/hr/engagements/${e.id}/status`, { version: e.version, to })
    assert.equal(r.status, 200)
    e = r.body.engagement
  }
  assert.equal((await owner.post(`/hr/engagements/${e.id}/status`, { version: e.version, to: 'cancelled' })).body.error, 'reason_required')
  assert.equal((await owner.post(`/hr/engagements/${e.id}/status`, { version: e.version - 1, to: 'cancelled', reason: 'x' })).status, 409)
  const cancelled = await owner.post(`/hr/engagements/${e.id}/status`, { version: e.version, to: 'cancelled', reason: 'Candidate left' })
  assert.equal(cancelled.body.engagement.status, 'cancelled')
  assert.equal((await owner.post('/hr/engagements', { applicationId: appId })).status, 201, 'a cancelled placement can be replaced')

  const log = await app.prisma.activityLog.findMany({ where: { entityType: 'engagement', entityId: e.id, action: 'status_changed' } })
  assert.ok(log.length >= 3)
  assert.ok(log.every((l) => l.newValue === null || typeof l.newValue === 'string'))
})

test('payment status has its own map and is invisible to candidates and businesses', async () => {
  const { cand, appId } = await applicationAt(['shortlisted', 'submitted_to_employer', 'selected'])
  let e = (await owner.post('/hr/engagements', { applicationId: appId })).body.engagement
  assert.equal((await owner.post(`/hr/engagements/${e.id}/payment`, { version: e.version, to: 'paid' })).body.error, 'invalid_transition')
  for (const to of ['due', 'paid']) {
    const r = await owner.post(`/hr/engagements/${e.id}/payment`, { version: e.version, to })
    assert.equal(r.status, 200)
    e = r.body.engagement
  }
  assert.equal((await owner.post(`/hr/engagements/${e.id}/payment`, { version: e.version, to: 'disputed' })).body.error, 'reason_required')
  const forced = await owner.post(`/hr/engagements/${e.id}/payment`, { version: e.version, to: 'not_due', override: true, reason: 'Entered by mistake' })
  assert.equal(forced.body.engagement.paymentStatus, 'not_due')
  assert.ok((await app.prisma.activityLog.count({ where: { entityId: e.id, action: 'status_overridden' } })) >= 1)

  for (const who of [cand, biz]) {
    const mine = await who.get('/me/engagements')
    assert.equal(mine.status, 200)
    const text = JSON.stringify(mine.body)
    for (const hidden of ['paymentStatus', 'agreedPay', 'ownerAdmin', 'statusReason']) assert.ok(!text.includes(hidden), `${hidden} must not reach a ${who === cand ? 'candidate' : 'business'}`)
    assert.ok(mine.body.items.some((x) => x.id === e.id))
  }
  assert.equal((await hr.get('/hr/engagements')).status, 403)
  const list = await owner.get('/hr/engagements?payment=not_due')
  assert.ok(list.body.items.some((x) => x.id === e.id))
})

test('a selected application cannot be withdrawn while its placement is live', async () => {
  const { cand, appId, job } = await applicationAt(['shortlisted', 'submitted_to_employer', 'selected'])
  const e = (await owner.post('/hr/engagements', { applicationId: appId })).body.engagement
  const row = await app.prisma.application.findUnique({ where: { id: appId } })
  const { changeStatus } = await import('../db/status.js')
  const cv = { userId: cand.id, candidateProfileId: cand.profileId, approvedEmployerIds: [], employerIds: [] }
  await assert.rejects(changeStatus(app.prisma, cv, { entity: 'application', id: appId, version: row.version, to: 'withdrawn' }), (err) => err.body?.error === 'invalid_transition')
  assert.ok(e.id && job.ref)
})

test('notes are admin only, logged when opened, and cannot be changed or deleted', async () => {
  const { appId } = await applicationAt(['shortlisted'])
  assert.equal((await hr.post('/hr/notes', { entityType: 'application', entityId: appId, body: 'x' })).status, 403)
  assert.equal((await hr.get(`/hr/notes?entityType=application&entityId=${appId}`)).status, 403)
  assert.equal((await hr.post(`/hr/applications/${appId}/status`, { version: 1, to: 'selected' })).status, 403, 'HR cannot send people to a business or select them')
  const added = await owner.post('/hr/notes', { entityType: 'application', entityId: appId, body: 'Called twice, no answer.' })
  assert.equal(added.status, 201)
  assert.equal((await owner.post('/hr/notes', { entityType: 'application', entityId: appId, body: '   ' })).status, 422)
  assert.equal((await owner.post('/hr/notes', { entityType: 'nonsense', entityId: appId, body: 'x' })).status, 422)

  const list = await owner.get(`/hr/notes?entityType=application&entityId=${appId}`)
  assert.equal(list.body.items.length, 1)
  assert.equal(list.body.items[0].body, 'Called twice, no answer.')
  assert.equal(await app.prisma.activityLog.count({ where: { entityId: appId, action: 'viewed', field: 'notes' } }), 1)
  assert.ok(!JSON.stringify(await app.prisma.activityLog.findMany({ where: { entityId: appId, action: 'note_added' } })).includes('Called twice'))

  for (const attempt of [(tx) => tx.note.updateMany({ data: { body: 'changed' } }), (tx) => tx.note.deleteMany({})]) {
    const err = await app.prisma.$transaction(attempt).then(() => null, (e) => e)
    assert.ok(err, 'the database must refuse')
    assert.match(JSON.stringify({ m: err.message, c: err.cause?.originalCode, d: err.meta }), /42501|permission denied/)
  }
  assert.equal(await app.prisma.note.count(), 1)
})
