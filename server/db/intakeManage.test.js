// Spec 0009: requirement intake and HR job management against the database (PGlite as yzi_app).
// The model and R2 are fakes; nothing leaves the machine.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb, makeReady } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { setBirthDate, signInWithGoogle } from './users.js'
import { grantRole } from './admins.js'
import { createTag, listTags } from './tags.js'
import { createJob, listJobsForHr, updateJob } from './jobs.js'
import { apply } from './applications.js'
import { draftFromJd, getJdFile, searchEmployers } from './intake.js'
import { attentionCounts, changeJobStatus, getApplicationForHr, jobHistory, listApplicationsForHr } from './hrManage.js'
import { listPublicJobs } from './publicJobs.js'
import { changeStatus } from './status.js'
import { toHttpError } from './errors.js'

const TODAY = '2026-12-03'
const OWNER = 'owner@im.test'
let t
let n = 0
const uniq = (l) => `${l}${++n}@im.test`
before(async () => {
  t = await createTestDb()
})
after(async () => {
  await t?.close()
})
const viewerOf = (id) => resolveViewer(t.prisma, { userId: id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) })
async function httpError(p) {
  try {
    await p
  } catch (err) {
    const m = toHttpError(err)
    if (!m) throw err
    return m
  }
  assert.fail('expected the call to fail')
}
async function person(email, name = 'Asha') {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
  await setBirthDate(t.prisma, await viewerOf(user.id), '1995-01-01', { today: TODAY })
  return user
}
function memoryStorage() {
  const objects = new Map()
  return {
    bucket: 'test',
    objects,
    put: async (k, b) => void objects.set(k, Buffer.from(b)),
    get: async (k) => objects.get(k),
    remove: async (k) => void objects.delete(k),
  }
}
function zip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of entries) {
    const nb = Buffer.from(name)
    const data = Buffer.from(text)
    const l = Buffer.alloc(30)
    l.writeUInt32LE(0x04034b50, 0)
    l.writeUInt32LE(data.length, 18)
    l.writeUInt32LE(data.length, 22)
    l.writeUInt16LE(nb.length, 26)
    locals.push(l, nb, data)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(nb.length, 28)
    c.writeUInt32LE(offset, 42)
    centrals.push(c, nb)
    offset += 30 + nb.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50, 0)
  e.writeUInt16LE(entries.length, 8)
  e.writeUInt16LE(entries.length, 10)
  e.writeUInt32LE(cd.length, 12)
  e.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, e])
}
const DOCX = zip([['[Content_Types].xml', '<Types/>'], ['word/document.xml', 'JD']])

let s
async function setup() {
  if (s) return s
  const owner = await person(OWNER)
  const ownerV = await viewerOf(owner.id)
  const hrUser = await person(uniq('hr'), 'Hema HR')
  await grantRole(t.prisma, ownerV, { userId: hrUser.id, role: 'hr' })
  const hr = await viewerOf(hrUser.id)
  const pune = await createTag(t.prisma, ownerV, { kind: 'city', slug: 'pune', label: 'Pune' })
  const billing = await createTag(t.prisma, ownerV, { kind: 'skill', slug: 'billing', label: 'Billing' })
  const fullTime = (await listTags(t.prisma, { kind: 'engagement_type' })).find((x) => x.slug === 'full_time')
  const existing = await createJob(t.prisma, hr, { title: 'Seed job', companyName: 'Known Retail', description: 'x', engagementTypeTagId: fullTime.id, cityTagId: pune.id, workMode: 'on_site' }, { today: TODAY })
  s = { owner, ownerV, hrUser, hr, pune, billing, fullTime, existing }
  return s
}

const goodModel = async () => ({
  title: 'Store cashier', companyName: 'Known Retail', description: 'Billing at the counter.', responsibilities: null, qualifications: null,
  engagementType: 'Full time', workMode: 'on_site', city: 'Pune', payMinRupees: 18000, payMaxRupees: 22000, payUnit: 'month', openings: 2,
  startDate: null, applyBy: '2026-12-31', durationValue: null, durationUnit: null, experienceMinYears: 1, workHours: null, perks: null,
  skills: ['Billing', 'Tally'], notes: ['Hours not stated'],
})

test('AC-1 to AC-5, AC-9: a JD is stored, drafted, matched and logged; failures still give a form', async () => {
  const { hr } = await setup()
  const storage = memoryStorage()
  let seen
  const out = await draftFromJd(t.prisma, hr, { buffer: DOCX, fileName: encodeURIComponent('Cashier JD.docx') }, { storage, llmCall: async (a) => ((seen = a), goodModel()), today: TODAY })
  assert.equal(out.aiOk, true)
  assert.equal(out.fileName, 'Cashier JD.docx')
  assert.equal(seen.file.mimeType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.match(seen.prompt, /2026-12-03/)
  assert.deepEqual([out.draft.title, out.draft.payMinPaise, out.draft.payDisclosed], ['Store cashier', 1800000, false])
  assert.equal(out.matches.cityTagId, s.pune.id)
  assert.equal(out.matches.typeTagId, s.fullTime.id)
  assert.deepEqual(out.matches.skillTagIds, [s.billing.id])
  assert.deepEqual(out.matches.skillsNew, ['Tally'])
  assert.equal(out.employerMatch?.name, 'Known Retail')
  const file = await t.prisma.file.findUnique({ where: { id: out.fileId } })
  assert.equal(file.kind, 'jd')
  assert.ok(storage.objects.has(file.r2Key))
  assert.equal((await t.prisma.activityLog.findFirst({ where: { entityId: file.id, action: 'ai_draft' } })).field, 'ok')

  const failed = await draftFromJd(t.prisma, hr, { text: 'Cashier wanted in Pune' }, { storage, llmCall: async () => { throw new Error('timeout') }, today: TODAY, log: () => {} })
  assert.equal(failed.aiOk, false)
  assert.equal(failed.fileName, 'Pasted text')
  assert.match(failed.notes[0], /couldn't read this JD/)
  assert.ok((await t.prisma.file.findUnique({ where: { id: failed.fileId } })).r2Key.endsWith('.txt'))

  const image = await draftFromJd(t.prisma, hr, { buffer: Buffer.from('ffd8ffe000104a464946', 'hex'), fileName: 'photo.jpg' }, { storage, llmCall: async (a) => ((seen = a), goodModel()), today: TODAY })
  assert.equal(image.aiOk, true)
  assert.equal(seen.image.mimeType, 'image/jpeg')
  assert.equal(seen.file, undefined)

  const before = await t.prisma.file.count()
  assert.equal((await httpError(draftFromJd(t.prisma, hr, { buffer: zip([['a.txt', 'x']]), fileName: 'renamed.docx' }, { storage, llmCall: goodModel }))).status, 415)
  assert.equal((await httpError(draftFromJd(t.prisma, hr, { buffer: Buffer.alloc(0), fileName: 'a.pdf' }, { storage, llmCall: goodModel }))).status, 422)
  assert.equal((await httpError(draftFromJd(t.prisma, hr, { text: 'x'.repeat(20001) }, { storage, llmCall: goodModel }))).status, 413)
  assert.equal(await t.prisma.file.count(), before, 'refused uploads store nothing')
})

test('AC-9: the 31st AI run in an hour is refused; AC-14: a candidate cannot use intake', async () => {
  const { owner } = await setup()
  const hr2User = await person(uniq('hr2'))
  await grantRole(t.prisma, await viewerOf(owner.id), { userId: hr2User.id, role: 'hr' })
  const hr2 = await viewerOf(hr2User.id)
  const file = await t.prisma.file.create({ data: { bucket: 't', r2Key: `k${n}`, kind: 'jd', contentType: 'text/plain', sizeBytes: 1, sha256: 'x', uploadedById: hr2User.id } })
  await t.prisma.activityLog.createMany({ data: Array.from({ length: 30 }, () => ({ actorId: hr2User.id, actorKind: 'hr', entityType: 'file', entityId: file.id, action: 'ai_draft', field: 'ok' })) })
  assert.equal((await httpError(draftFromJd(t.prisma, hr2, { text: 'JD' }, { storage: memoryStorage(), llmCall: goodModel }))).status, 429)
  const cand = await viewerOf((await person(uniq('cand'))).id)
  assert.equal((await httpError(draftFromJd(t.prisma, cand, { text: 'JD' }, { storage: memoryStorage(), llmCall: goodModel }))).status, 403)
})

test('AC-6, AC-7: drafts save with a chosen or new employer, new tags and the JD; rules hold', async () => {
  const { hr, ownerV, pune, fullTime } = await setup()
  const storage = memoryStorage()
  const jd = await draftFromJd(t.prisma, hr, { text: 'JD text' }, { storage, llmCall: goodModel, today: TODAY })
  const base = { title: 'Delivery rider', description: 'Deliver orders', engagementTypeTagId: fullTime.id, workMode: 'on_site', status: 'draft', jdFileId: jd.fileId }
  const draft = await createJob(t.prisma, hr, { ...base, employer: { name: 'Fresh Foods', contactName: 'Ravi', contactPhone: '+91 98765 43210', website: 'freshfoods.in' }, newCities: ['Nashik'], newSkills: ['Two wheeler', 'Billing'] }, { today: TODAY })
  assert.equal(draft.status, 'draft')
  assert.equal(draft.visible, false)
  assert.equal(draft.city?.label, 'Nashik')
  assert.deepEqual(draft.skills.map((x) => x.label).sort(), ['Billing', 'Two wheeler'])
  const emp = await t.prisma.employer.findFirst({ where: { name: 'Fresh Foods' } })
  assert.deepEqual([emp.contactName, emp.approvalStatus], ['Ravi', 'approved'])
  assert.ok(!(await listPublicJobs(t.prisma, { today: TODAY })).items.some((i) => i.ref === draft.ref), 'a draft is never public')
  assert.ok(!(await listJobsForHr(t.prisma, hr, {})).items.some((i) => i.ref === draft.ref), 'drafts hidden by default')
  assert.ok((await listJobsForHr(t.prisma, hr, { status: 'draft' })).items.some((i) => i.ref === draft.ref))
  // Same name reuses the employer; duplicates count drafts; rules refuse bad input.
  const again = await createJob(t.prisma, hr, { ...base, title: 'Packer', cityTagId: pune.id, employer: { name: 'fresh  foods' } }, { today: TODAY })
  assert.equal((await t.prisma.opportunity.findUnique({ where: { ref: again.ref } })).employerId, emp.id)
  assert.deepEqual(await httpError(createJob(t.prisma, hr, { ...base, title: 'Packer', cityTagId: pune.id, employerId: emp.id }, { today: TODAY })), { status: 409, body: { error: 'duplicate', ref: again.ref } })
  assert.equal((await httpError(createJob(t.prisma, hr, { ...base, cityTagId: pune.id, companyName: 'X', visible: true }, { today: TODAY }))).body.field, 'visible')
  assert.equal((await httpError(createJob(t.prisma, hr, { ...base, cityTagId: pune.id, companyName: 'Yes Co', newSkills: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'] }, { today: TODAY }))).body.field, 'new_tags')
  assert.equal((await httpError(createJob(t.prisma, hr, { ...base, cityTagId: pune.id, companyName: 'Zed Co', newSkills: ['<b>'] }, { today: TODAY }))).body.field, 'new_skills')
  const resume = await t.prisma.file.create({ data: { bucket: 't', r2Key: `r${n}`, kind: 'resume', contentType: 'application/pdf', sizeBytes: 1, sha256: 'x', uploadedById: s.owner.id } })
  assert.equal((await httpError(createJob(t.prisma, hr, { ...base, cityTagId: pune.id, companyName: 'Wye Co', jdFileId: resume.id }, { today: TODAY }))).body.field, 'jd_file_id')
  assert.equal((await httpError(createJob(t.prisma, hr, { ...base, cityTagId: pune.id, companyName: 'Vee Co', status: 'open' }, { today: TODAY }))).body.field, 'status')
  // Pending employer: refused at save.
  const pending = await t.prisma.employer.create({ data: { name: 'Pending Co', maskedLabel: 'A company', approvalStatus: 'pending' } })
  assert.equal((await httpError(createJob(t.prisma, hr, { ...base, cityTagId: pune.id, employerId: pending.id }, { today: TODAY }))).body.error, 'employer_not_approved')
  assert.deepEqual((await searchEmployers(t.prisma, hr, 'fre')).map((e) => Object.keys(e).sort()), [['id', 'name']])
  // JD download: jd files only.
  assert.equal((await getJdFile(t.prisma, hr, jd.fileId, { storage })).fileName.startsWith('JD-'), true)
  assert.equal((await httpError(getJdFile(t.prisma, hr, resume.id, { storage }))).status, 404)
  assert.ok(ownerV)
})

test('AC-8, AC-10, AC-11: publish, pause, fill, reopen, close with reasons; history is readable', async () => {
  const { hr, pune, fullTime } = await setup()
  const job = await createJob(t.prisma, hr, { title: 'Picker', companyName: 'Box Co', description: 'Pick', engagementTypeTagId: fullTime.id, cityTagId: pune.id, workMode: 'on_site', status: 'draft', payMinPaise: 1500000, payUnit: 'month' }, { today: TODAY })
  let v = 1
  const move = async (to, reason) => {
    const out = await changeJobStatus(t.prisma, hr, { ref: job.ref, version: v, to, reason }, { today: TODAY })
    v = out.version
    return out
  }
  assert.equal((await move('open')).status, 'open')
  assert.equal((await move('paused', 'Client asked')).status, 'paused')
  const filled = await move('filled')
  assert.equal(filled.active, false)
  const reopened = await move('open')
  assert.deepEqual([reopened.status, reopened.active], ['open', true])
  // A field edit between moves: History shows the city's label and pay in rupees, not ids or paise.
  const nashik = await createTag(t.prisma, s.ownerV, { kind: 'city', slug: `nashik-${++n}`, label: 'Nashik' })
  v = (await updateJob(t.prisma, hr, { ref: job.ref, version: v, data: { cityTagId: nashik.id, payMinPaise: 2500000 } })).version
  assert.deepEqual(await httpError(changeJobStatus(t.prisma, hr, { ref: job.ref, version: v, to: 'closed' })), { status: 422, body: { error: 'reason_required' } })
  assert.equal((await httpError(changeJobStatus(t.prisma, hr, { ref: job.ref, version: v - 1, to: 'paused' }))).status, 409)
  const closed = await move('closed', 'Role cancelled')
  assert.equal(closed.status, 'closed')
  assert.equal((await httpError(changeJobStatus(t.prisma, hr, { ref: job.ref, version: v, to: 'open' }))).body.error, 'invalid_transition')
  const hist = await jobHistory(t.prisma, hr, { ref: job.ref })
  assert.ok(hist.items.some((i) => i.field === 'status' && i.newValue === 'closed' && i.reason === 'Role cancelled'))
  assert.ok(hist.items.every((i) => i.actor))
  const city = hist.items.find((i) => i.field === 'city_tag_id')
  assert.deepEqual([city.oldValue, city.newValue], ['Pune', 'Nashik'])
  const pay = hist.items.find((i) => i.field === 'pay_min_paise')
  assert.deepEqual([pay.oldValue, pay.newValue], ['₹15,000', '₹25,000'])
  // Status side effects are not repeated as their own rows; the job's created row stays.
  assert.ok(!hist.items.some((i) => ['status_reason', 'closed_at', 'published_at'].includes(i.field)))
  assert.ok(hist.items.some((i) => i.action === 'created'))
  // A discarded draft gets its fixed reason; a suspended employer blocks publishing.
  const d2 = await createJob(t.prisma, hr, { title: 'Discard me', companyName: 'Box Co', description: 'x', engagementTypeTagId: fullTime.id, cityTagId: pune.id, workMode: 'on_site', status: 'draft' }, { today: TODAY })
  const discarded = await changeJobStatus(t.prisma, hr, { ref: d2.ref, version: 1, to: 'closed' }, { today: TODAY })
  assert.equal(discarded.statusReason, 'Discarded draft')
  const d3 = await createJob(t.prisma, hr, { title: 'Blocked', companyName: 'Gone Co', description: 'x', engagementTypeTagId: fullTime.id, cityTagId: pune.id, workMode: 'on_site', status: 'draft' }, { today: TODAY })
  const gone = await t.prisma.employer.findFirst({ where: { name: 'Gone Co' } })
  await changeStatus(t.prisma, s.ownerV, { entity: 'employer', id: gone.id, version: gone.version, to: 'suspended', reason: 'Unpaid' }, { today: TODAY })
  assert.equal((await httpError(changeJobStatus(t.prisma, hr, { ref: d3.ref, version: 1, to: 'open' }))).body.error, 'employer_not_approved')
  const cand = await viewerOf((await person(uniq('c'))).id)
  assert.equal((await httpError(changeJobStatus(t.prisma, cand, { ref: d3.ref, version: 1, to: 'open' }))).status, 403)
})

test('AC-12, AC-13: applications across jobs, opened rows are logged, Needs attention counts', async () => {
  const { hr, existing } = await setup()
  const fresh = await viewerOf(s.existing ? (await person(uniq('appl'), 'Kiran Rao')).id : null)
  await makeReady(t.prisma, fresh.userId)
  await t.prisma.opportunity.update({ where: { ref: existing.ref }, data: { visible: true } })
  const app = await apply(t.prisma, await viewerOf(fresh.userId), { ref: existing.ref }, { today: TODAY })
  const list = await listApplicationsForHr(t.prisma, hr, { q: 'kiran' })
  assert.deepEqual(list.items.map((i) => i.applicationId), [app.id])
  assert.equal(list.items[0].email, undefined, 'no contact details in the list')
  assert.equal((await listApplicationsForHr(t.prisma, hr, { status: 'shortlisted', q: 'kiran' })).items.length, 0)
  assert.equal((await listApplicationsForHr(t.prisma, hr, { ref: '999999' })).items.length, 0)
  assert.equal((await httpError(listApplicationsForHr(t.prisma, hr, { from: '3 Dec' }))).status, 400)
  const before = await t.prisma.activityLog.count({ where: { entityId: app.id, action: 'viewed' } })
  const opened = await getApplicationForHr(t.prisma, hr, app.id)
  assert.ok(opened.email)
  assert.equal(await t.prisma.activityLog.count({ where: { entityId: app.id, action: 'viewed' } }), before + 1)

  const zero = await attentionCounts(t.prisma, hr, { today: TODAY })
  await t.prisma.application.update({ where: { id: app.id }, data: { candidateAppliedAt: new Date(Date.now() - 73 * 3600 * 1000) } })
  await t.prisma.opportunity.update({ where: { ref: existing.ref }, data: { applyBy: new Date('2026-12-01T00:00:00Z') } })
  const counts = await attentionCounts(t.prisma, hr, { today: TODAY })
  assert.equal(counts.staleApplied, zero.staleApplied + 1)
  assert.equal(counts.pastApplyBy, zero.pastApplyBy + 1)
  assert.ok((await listApplicationsForHr(t.prisma, hr, { stale: '1' })).items.some((i) => i.applicationId === app.id))
  assert.ok((await listJobsForHr(t.prisma, hr, { status: 'open', pastApplyBy: '1', today: TODAY })).items.some((i) => i.ref === existing.ref))
})

test('AC-12, AC-13: near misses stay out of Needs attention; India day edges are inclusive', async () => {
  const { hr, pune, fullTime } = await setup()
  const job = await createJob(t.prisma, hr, { title: 'Edge cases job', companyName: 'Edge Co', description: 'x', engagementTypeTagId: fullTime.id, cityTagId: pune.id, workMode: 'on_site' }, { today: TODAY })
  await t.prisma.opportunity.update({ where: { ref: job.ref }, data: { visible: true } })
  const applicant = async (name) => {
    const u = await person(uniq('edge'), name)
    await makeReady(t.prisma, u.id)
    return apply(t.prisma, await viewerOf(u.id), { ref: job.ref }, { today: TODAY })
  }
  const base = await attentionCounts(t.prisma, hr, { today: TODAY })

  // Applied 71 hours ago is not stale yet; 73 hours is.
  const a = await applicant('Seventyone Hours')
  const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000)
  await t.prisma.application.update({ where: { id: a.id }, data: { candidateAppliedAt: hoursAgo(71) } })
  assert.equal((await attentionCounts(t.prisma, hr, { today: TODAY })).staleApplied, base.staleApplied)
  await t.prisma.application.update({ where: { id: a.id }, data: { candidateAppliedAt: hoursAgo(73) } })
  assert.equal((await attentionCounts(t.prisma, hr, { today: TODAY })).staleApplied, base.staleApplied + 1)

  // A draft untouched 6 days is fine; 8 days needs attention.
  const d = await createJob(t.prisma, hr, { title: 'Edge draft', companyName: 'Edge Co', description: 'x', engagementTypeTagId: fullTime.id, workMode: 'remote', status: 'draft' }, { today: TODAY })
  await t.prisma.opportunity.update({ where: { ref: d.ref }, data: { updatedAt: hoursAgo(6 * 24) } })
  assert.equal((await attentionCounts(t.prisma, hr, { today: TODAY })).oldDrafts, base.oldDrafts)
  await t.prisma.opportunity.update({ where: { ref: d.ref }, data: { updatedAt: hoursAgo(8 * 24) } })
  assert.equal((await attentionCounts(t.prisma, hr, { today: TODAY })).oldDrafts, base.oldDrafts + 1)
  assert.ok((await listJobsForHr(t.prisma, hr, { status: 'draft', staleDrafts: '1', today: TODAY })).items.some((j) => j.ref === d.ref))

  // 23:59 India time on 30 Nov belongs to 30 Nov; 00:01 on 1 Dec belongs to 1 Dec (both ends inclusive).
  const late = await applicant('Late Night')
  const early = await applicant('Early Morning')
  await t.prisma.application.update({ where: { id: late.id }, data: { candidateAppliedAt: new Date('2026-11-30T18:29:00Z') } })
  await t.prisma.application.update({ where: { id: early.id }, data: { candidateAppliedAt: new Date('2026-11-30T18:31:00Z') } })
  // Only these two are compared: the earlier applicant's time moves with the real clock.
  const day = async (d1) => (await listApplicationsForHr(t.prisma, hr, { from: d1, to: d1, ref: String(job.ref) })).items.map((i) => i.applicationId).filter((id) => id === late.id || id === early.id)
  assert.deepEqual(await day('2026-11-30'), [late.id])
  assert.deepEqual(await day('2026-12-01'), [early.id])

  // Apply by today (India) is not past yet; yesterday is.
  await t.prisma.opportunity.update({ where: { ref: job.ref }, data: { applyBy: new Date(`${TODAY}T00:00:00Z`) } })
  assert.equal((await attentionCounts(t.prisma, hr, { today: TODAY })).pastApplyBy, base.pastApplyBy)
  await t.prisma.opportunity.update({ where: { ref: job.ref }, data: { applyBy: new Date('2026-12-02T00:00:00Z') } })
  assert.equal((await attentionCounts(t.prisma, hr, { today: TODAY })).pastApplyBy, base.pastApplyBy + 1)
})

test('AC-11: History names employers, keeps dates readable and cuts long text to 200 characters', async () => {
  const { hr, pune, fullTime } = await setup()
  const job = await createJob(t.prisma, hr, { title: 'History labels job', companyName: 'Old Name Co', description: 'Short', engagementTypeTagId: fullTime.id, cityTagId: pune.id, workMode: 'on_site' }, { today: TODAY })
  const long = 'L'.repeat(300)
  await updateJob(t.prisma, hr, { ref: job.ref, version: job.version, data: { companyName: 'New Name Co', applyBy: '2026-12-20', description: long } }, { today: TODAY })
  const { items } = await jobHistory(t.prisma, hr, { ref: job.ref })
  const row = (f) => items.find((i) => i.field === f)
  assert.deepEqual([row('employer_id').oldValue, row('employer_id').newValue], ['Old Name Co', 'New Name Co'])
  assert.equal(row('apply_by').newValue, '2026-12-20')
  assert.equal(row('description').newValue.length, 201)
  assert.ok(row('description').newValue.endsWith('…'))
  // Ids never show raw: every value is a label, rupees, a date, text or Set.
  assert.ok(items.every((i) => ![i.oldValue, i.newValue].some((v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v))))
})
