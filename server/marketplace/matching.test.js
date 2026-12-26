// Ranking people for a job, shortlisting, introductions and the people view (spec 0012 call 14, scope 34).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

let app
let owner
let hr
let job
let types
before(async () => {
  app = await startTestApp()
  owner = await app.signIn('owner@app.test', 'Owner')
  hr = await app.signIn('hr@match.test', 'Hira')
  await owner.post('/hr/team', { email: 'hr@match.test', role: 'hr' })
  types = await app.prisma.tag.findMany({ where: { kind: 'engagement_type', active: true }, orderBy: { slug: 'asc' } })
  const created = await hr.post('/hr/jobs', { title: 'Remote biller', description: 'Billing work.', workMode: 'remote', engagementTypeTagId: types[0].id, companyName: 'Match Co' })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  job = created.body.job
})
after(() => app.close())

async function person(email, { wants = types[0].id, availability = 'available_now', stale = false, share = false } = {}) {
  const p = await app.candidate(email, email.split('@')[0], { share })
  await app.prisma.profileTag.deleteMany({ where: { profileId: p.profileId } })
  await app.prisma.profileTag.create({ data: { profileId: p.profileId, tagId: wants } })
  await app.prisma.candidateProfile.update({
    where: { id: p.profileId },
    data: { availability, ...(availability === 'available_from' ? { availableFrom: new Date('2027-06-01T00:00:00Z') } : {}), ...(stale ? { availabilityUpdatedAt: new Date(Date.now() - 40 * 86400000) } : {}) },
  })
  return p
}

test('the ranking puts the best fit first with reasons, and leaves out people who cannot take the job', async () => {
  const best = await person('best@match.test')
  const other = await person('other@match.test', { wants: types[1].id })
  const away = await person('away@match.test', { availability: 'not_available' })
  const noConsent = await app.signIn('noconsent@match.test') // never gave the profile consent
  const applied = await person('applied@match.test')
  await app.prisma.application.create({ data: { opportunityId: job.id, candidateProfileId: applied.profileId, origin: 'applied', status: 'applied', candidateAppliedAt: new Date(), createdById: applied.id } })

  const r = await owner.get(`/hr/jobs/${job.ref}/matches`)
  assert.equal(r.status, 200)
  const names = r.body.items.map((i) => i.name)
  assert.deepEqual(names, ['best', 'other'])
  assert.ok(r.body.items[0].score > r.body.items[1].score)
  assert.ok(r.body.items[0].reasons.some((x) => x.startsWith('Wants ')))
  assert.ok(!names.includes('away') && !names.includes('applied') && !names.includes('noconsent'))
  assert.equal(await app.prisma.activityLog.count({ where: { entityId: job.id, action: 'viewed', field: 'matching' } }), 1)
  assert.ok(best.id && other.id && away.id && noConsent.id)

  assert.equal((await hr.get(`/hr/jobs/${job.ref}/matches`)).status, 403, 'HR does not rank people')
  assert.equal((await owner.get('/hr/jobs/999999/matches')).status, 404)
})

test('shortlisting makes a hidden suggestion, once, and it shows under introductions', async () => {
  const p = await person('short@match.test')
  const ok = await owner.post(`/hr/jobs/${job.ref}/shortlist`, { candidateProfileId: p.profileId, matchReason: 'Wants Part time, Remote' })
  assert.equal(ok.status, 201)
  const row = await app.prisma.application.findUnique({ where: { id: ok.body.application.id } })
  assert.deepEqual([row.origin, row.status, row.candidateAppliedAt], ['admin_suggested', 'shortlisted', null])
  assert.equal((await owner.post(`/hr/jobs/${job.ref}/shortlist`, { candidateProfileId: p.profileId })).status, 409)
  assert.equal((await hr.post(`/hr/jobs/${job.ref}/shortlist`, { candidateProfileId: p.profileId })).status, 403)

  // The candidate does not see it yet, and it is out of the next ranking.
  assert.equal((await p.get('/me/applications')).body.items.length, 0)
  assert.ok(!(await owner.get(`/hr/jobs/${job.ref}/matches`)).body.items.some((i) => i.name === 'short'))

  const intros = await owner.get('/hr/introductions')
  const mine = intros.body.items.find((i) => i.applicationId === row.id)
  assert.deepEqual([mine.origin, mine.status, mine.job.ref], ['admin_suggested', 'shortlisted', job.ref])
  // An admin can send it to the business through the admin move route.
  const sent = await owner.post(`/hr/applications/${row.id}/status`, { version: mine.version, to: 'submitted_to_employer' })
  assert.equal(sent.status, 200)
})

test('the people view filters by availability and by stale availability', async () => {
  await person('stale@match.test', { stale: true, availability: 'available_from' })
  const all = await owner.get('/hr/people')
  assert.equal(all.status, 200)
  const stale = await owner.get('/hr/people?stale=1')
  assert.ok(stale.body.items.length >= 1 && stale.body.items.every((i) => i.stale))
  assert.ok(stale.body.items.some((i) => i.name === 'stale'))
  const from = await owner.get('/hr/people?availability=available_from')
  assert.ok(from.body.items.every((i) => i.availability === 'available_from'))
  assert.equal((await owner.get('/hr/people?availability=nope')).status, 422)
  assert.equal((await hr.get('/hr/people')).status, 403)
})
