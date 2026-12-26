// The HR Lists screen for skills (spec 0011 AC-9 to AC-11, skills only): list, rename, switch off and on, approve, merge.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { inTransaction } from '../db/shared.js'
import { sortSkillNames, tagsFromNames } from '../db/tags.js'
import { listPublicTags } from '../db/publicTags.js'
import { resolveViewer } from '../db/viewer.js'
import { createJob } from '../db/jobs.js'

let app
let owner
let hr
let seeker
before(async () => {
  app = await startTestApp()
  owner = await app.signIn('owner@app.test', 'Owner')
  hr = await app.signIn('hr@lists.test', 'Hr Person')
  assert.equal((await owner.post('/hr/team', { email: 'hr@lists.test', role: 'hr' })).status, 201)
  seeker = await app.candidate('seeker@lists.test', 'Seeker')
})
after(() => app.close())

const viewerOf = (user) => resolveViewer(app.prisma, { userId: user.id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set(['owner@app.test']) })
const typed = async (user, names) => {
  const viewer = await viewerOf(user) // before the transaction: the test pool has one connection
  return inTransaction(app.prisma, (tx) => tagsFromNames(tx, viewer, 'skill', names, 'profile'))
}
const entry = async (who, q) => (await who.get(`/hr/lists?kind=skill&q=${encodeURIComponent(q)}`)).body.items.find((i) => i.label.toLowerCase() === q.toLowerCase())

test('AC-9: only HR, admins and owners may open the Lists screen (skills and cities)', async () => {
  assert.equal((await app.guest('/hr/lists?kind=skill')).status, 401)
  assert.equal((await seeker.get('/hr/lists?kind=skill')).status, 403)
  assert.equal((await hr.get('/hr/lists?kind=skill')).status, 200)
  assert.equal((await hr.get('/hr/lists?kind=city')).status, 200)
  assert.equal((await hr.get('/hr/lists?kind=language')).status, 422)
  assert.equal((await hr.get('/hr/lists?kind=skill&view=nope')).status, 422)
})

test('AC-9: a skill a job seeker typed shows under Not approved with counts, and approving it offers it to everyone', async () => {
  const [bee] = await typed(seeker, ['Beekeeping'])
  const profile = await app.prisma.candidateProfile.findFirst({ where: { userId: seeker.id } })
  await app.prisma.profileTag.create({ data: { profileId: profile.id, tagId: bee.id } })
  const waiting = (await hr.get('/hr/lists?kind=skill&view=not_approved')).body
  const row = waiting.items.find((i) => i.label === 'Beekeeping')
  assert.ok(row, 'listed as waiting')
  assert.deepEqual([row.approved, row.profiles, row.jobs, row.active], [false, 1, 0, true])
  assert.equal(JSON.stringify(waiting).includes('seeker@lists.test'), false, 'counts only, never who')
  assert.ok(waiting.totals.notApproved >= 1)

  const other = await app.candidate('other@lists.test', 'Other')
  const seen = async () => (await listPublicTags(app.prisma, await viewerOf(other), { kind: 'skill', limit: 500 })).map((t) => t.label)
  assert.ok(!(await seen()).includes('Beekeeping'))
  const done = await hr.patch(`/hr/lists/${bee.id}`, { approved: true })
  assert.equal(done.status, 200)
  assert.equal(done.body.entry.approved, true)
  assert.ok((await seen()).includes('Beekeeping'))
  assert.equal((await hr.get('/hr/lists?kind=skill&view=not_approved')).body.items.some((i) => i.label === 'Beekeeping'), false)
  assert.equal((await seeker.patch(`/hr/lists/${bee.id}`, { approved: true })).status, 403)
})

test('AC-10: rename keeps the slug and the old name still finds the skill; a name in use is refused; switch off and on', async () => {
  const [typo] = await typed(seeker, ['Pythn'])
  const renamed = await hr.patch(`/hr/lists/${typo.id}`, { label: 'Python' })
  assert.equal(renamed.status, 200)
  assert.deepEqual([renamed.body.entry.label, renamed.body.entry.slug, renamed.body.entry.aliases], ['Python', typo.slug, ['pythn']])

  const [again] = await typed(seeker, ['pythn']) // the old spelling typed again
  assert.equal(again.id, typo.id, 'the old name leads to the same skill, no new one')
  assert.equal(sortSkillNames(['Pythn'], await app.prisma.tag.findMany({ where: { kind: 'skill' } })).tagIds[0], typo.id)

  const [other] = await typed(seeker, ['Pytho'])
  const clash = await hr.patch(`/hr/lists/${other.id}`, { label: 'python' })
  assert.deepEqual([clash.status, clash.body.error], [409, 'duplicate'])
  assert.equal((await hr.patch(`/hr/lists/${other.id}`, { label: '!!' })).status, 422)
  assert.equal((await hr.patch(`/hr/lists/${other.id}`, { label: 'X', active: false })).status, 422, 'one change at a time')

  const off = await hr.patch(`/hr/lists/${other.id}`, { active: false })
  assert.equal(off.body.entry.active, false)
  assert.equal((await hr.get('/hr/lists?kind=skill&view=off')).body.items.some((i) => i.id === other.id), true)
  assert.equal((await hr.patch(`/hr/lists/${other.id}`, { active: true })).body.entry.active, true)

  const log = await app.prisma.activityLog.findMany({ where: { entityType: 'tag', entityId: typo.id, field: 'label' } })
  assert.equal(log.length, 1)
})

test('AC-11: merging moves every profile and job once, keeps the old name findable, switches the old one off for good', async () => {
  const [js, javascript] = await typed(seeker, ['JS', 'Javascript'])
  const profiles = [await app.candidate('p1@lists.test'), await app.candidate('p2@lists.test')]
  const rows = await Promise.all(profiles.map((p) => app.prisma.candidateProfile.findFirst({ where: { userId: p.id } })))
  await app.prisma.profileTag.createMany({ data: [{ profileId: rows[0].id, tagId: js.id }, { profileId: rows[1].id, tagId: js.id }, { profileId: rows[1].id, tagId: javascript.id }] })
  const before = rows.map((r) => r.version)

  const bad = await hr.post(`/hr/lists/${js.id}/merge`, { intoId: js.id })
  assert.equal(bad.status, 422)
  const merged = await hr.post(`/hr/lists/${js.id}/merge`, { intoId: javascript.id })
  assert.equal(merged.status, 200)
  assert.equal(merged.body.moved.profiles, 2)
  assert.deepEqual([merged.body.target.profiles, merged.body.target.approved], [2, true])
  assert.ok(merged.body.target.aliases.includes('js'))

  assert.equal(await app.prisma.profileTag.count({ where: { tagId: js.id } }), 0)
  assert.equal(await app.prisma.profileTag.count({ where: { profileId: rows[1].id, tagId: javascript.id } }), 1, 'no double entry')
  const after = await Promise.all(rows.map((r) => app.prisma.candidateProfile.findUnique({ where: { id: r.id } })))
  assert.deepEqual(after.map((r, i) => r.version - before[i]), [1, 1], 'open editors see a conflict')

  const old = await app.prisma.tag.findUnique({ where: { id: js.id } })
  assert.deepEqual([old.active, old.mergedIntoId], [false, javascript.id])
  const [byOldName] = await typed(seeker, ['js'])
  assert.equal(byOldName.id, javascript.id, 'typing the old name gives the merged skill')
  const row = (await hr.get('/hr/lists?kind=skill&view=off')).body.items.find((i) => i.id === js.id)
  assert.equal(row.mergedInto.label, 'Javascript')

  assert.equal((await hr.patch(`/hr/lists/${js.id}`, { active: true })).body.error, 'merged')
  assert.equal((await hr.patch(`/hr/lists/${js.id}`, { label: 'JS2' })).body.error, 'merged')
  assert.equal((await hr.post(`/hr/lists/${js.id}/merge`, { intoId: javascript.id })).body.error, 'merged')
  const intoOff = await hr.post(`/hr/lists/${javascript.id}/merge`, { intoId: js.id })
  assert.equal(intoOff.status, 422, 'the target must be a live skill')
  const log = await app.prisma.activityLog.findMany({ where: { entityType: 'tag', reason: 'merge' } })
  assert.ok(log.length >= 2)
})

test('a merge also moves skills on jobs and raises the job version', async () => {
  const [a, b] = await typed(seeker, ['Tally', 'Tally ERP'])
  const type = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', slug: 'part_time' } })
  const city = await app.prisma.tag.findFirst({ where: { kind: 'city' } })
  const ownerViewer = await viewerOf(await app.prisma.user.findUnique({ where: { email: 'owner@app.test' } }))
  const job = await createJob(
    app.prisma,
    ownerViewer,
    { title: 'Accounts help', companyName: 'Lists Co', description: 'Tally work', engagementTypeTagId: type.id, cityTagId: city?.id, workMode: city ? 'on_site' : 'remote', skillTagIds: [a.id], visible: false, active: false, masked: false },
    { today: new Date() },
  )
  const res = await hr.post(`/hr/lists/${a.id}/merge`, { intoId: b.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.moved.jobs, 1)
  const row = await app.prisma.opportunity.findUnique({ where: { id: job.id } })
  assert.equal(row.version, job.version + 1)
  assert.equal(await app.prisma.opportunityTag.count({ where: { opportunityId: job.id, tagId: b.id } }), 1)
})
