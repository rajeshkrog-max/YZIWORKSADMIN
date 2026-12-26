// Spec 0008 (candidate side) against the database: profile save, consents, readiness, apply.
// PGlite as role yzi_app, every migration applied. Each test names the acceptance criteria it covers.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { setBirthDate, signInWithGoogle, signInWithTypedEmail } from './users.js'
import { grantRole } from './admins.js'
import { createTag, listTags } from './tags.js'
import { createJob, listApplicantsForHr } from './jobs.js'
import { apply, listOwn } from './applications.js'
import { setApplicationStatus } from './hrApplications.js'
import { RESUME_MAX_BYTES, cleanFileName, getApplicantResume, getOwnResume, removeResume, uploadResume } from './resumes.js'
import { getOwnProfile, saveProfile, setConsent } from './candidateProfile.js'
import { listPublicTags } from './publicTags.js'
import { listPublicJobs } from './publicJobs.js'
import { assertFilterSlugs, listForSignedIn, matchContextFor } from './signedInJobs.js'
import { parseJobFilters } from '../../netlify/lib/marketplace/jobFilters.js'
import { grantConsent } from './consents.js'
import { toHttpError } from './errors.js'
import { PROFILE_CONSENT_VERSION } from '../../netlify/lib/marketplace/consentText.js'

const TODAY = '2026-11-30'
const OWNER_EMAIL = 'owner@cs.test'
const ownerEmails = new Set([OWNER_EMAIL])
let t
let n = 0
const uniq = (label) => `${label}${++n}@cs.test`
before(async () => {
  t = await createTestDb()
})
after(async () => {
  await t?.close()
})

const parse = (q) => parseJobFilters(new URLSearchParams(q)).filters
const viewerOf = (userId) => resolveViewer(t.prisma, { userId, issuedAt: Date.now(), method: 'google' }, { ownerEmails })
async function httpError(promise) {
  try {
    await promise
  } catch (err) {
    const mapped = toHttpError(err)
    if (!mapped) throw err
    return mapped
  }
  assert.fail('expected the call to fail')
}
async function person(email, { birthDate = '1995-06-15', name = 'Asha' } = {}) {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
  if (birthDate) await setBirthDate(t.prisma, await viewerOf(user.id), birthDate, { today: TODAY })
  return user
}

let shared
async function base() {
  if (shared) return shared
  const owner = await person(OWNER_EMAIL)
  const ownerV = await viewerOf(owner.id)
  const admin = await person(uniq('admin'))
  await grantRole(t.prisma, ownerV, { userId: admin.id, role: 'admin' })
  const adminV = await viewerOf(admin.id)
  const pune = await createTag(t.prisma, adminV, { kind: 'city', slug: 'pune', label: 'Pune' })
  const billing = await createTag(t.prisma, adminV, { kind: 'skill', slug: 'billing', label: 'Billing' })
  const hidden = await createTag(t.prisma, adminV, { kind: 'skill', slug: 'secret_skill', label: 'Secret skill' })
  const types = await listTags(t.prisma, { kind: 'engagement_type' })
  const partTime = types.find((x) => x.slug === 'part_time')
  const job = await createJob(
    t.prisma,
    adminV,
    { title: 'Counter help', companyName: 'Shop Co', description: 'Billing', engagementTypeTagId: partTime.id, cityTagId: pune.id, pinCode: '411001', workMode: 'on_site', skillTagIds: [billing.id], visible: true, active: true, masked: false },
    { today: TODAY },
  )
  await createJob(
    t.prisma,
    adminV,
    { title: 'Hidden', companyName: 'Quiet Co', description: 'x', engagementTypeTagId: partTime.id, cityTagId: pune.id, workMode: 'on_site', skillTagIds: [hidden.id], visible: false, active: true, masked: false },
    { today: TODAY },
  )
  shared = { adminV, pune, billing, hidden, partTime, job }
  return shared
}

const profileOf = (b, over = {}) => ({ name: 'Asha', workMode: 'on_site', pinCode: '411001', cityTagId: b.pune.id, engagementTypeTagIds: [b.partTime.id], skillTagIds: [b.billing.id], ...over })

test('AC-7: the first save asks for the new consent even after a spec 0007 apply consent, and leaves one active row', async () => {
  const b = await base()
  const u = await person(uniq('old'))
  const v = await viewerOf(u.id)
  await grantConsent(t.prisma, v, { purpose: 'profile_processing', policyVersion: '2026-11-29' })
  assert.deepEqual(await httpError(saveProfile(t.prisma, v, profileOf(b), { today: TODAY })), { status: 422, body: { error: 'consent_required' } })
  const saved = await saveProfile(t.prisma, v, profileOf(b, { consentProfile: true, consentShare: true }), { today: TODAY })
  assert.equal(saved.ready, true)
  const active = await t.prisma.consent.findMany({ where: { userId: u.id, withdrawnAt: null } })
  assert.deepEqual(active.map((c) => [c.purpose, c.policyVersion]).sort(), [
    ['profile_processing', PROFILE_CONSENT_VERSION],
    ['share_with_employers', PROFILE_CONSENT_VERSION],
  ])
  assert.equal(await t.prisma.consent.count({ where: { userId: u.id, purpose: 'profile_processing' } }), 2, 'the old row stays, withdrawn')
})

test('AC-10: versions, a stale save, birth date only while empty, tags replaced, bad tags refused', async () => {
  const b = await base()
  const u = await person(uniq('ver'), { birthDate: null })
  const v = await viewerOf(u.id)
  const first = await saveProfile(t.prisma, v, profileOf(b, { birthDate: '1999-02-02', consentProfile: true }), { today: TODAY })
  assert.equal(first.version, 1)
  assert.equal(first.user.birthDate, '1999-02-02')
  assert.deepEqual(await httpError(saveProfile(t.prisma, v, profileOf(b), { today: TODAY })), { status: 422, body: { error: 'invalid', field: 'version' } })
  const second = await saveProfile(t.prisma, v, { ...profileOf(b, { skillTagIds: [] }), version: 1 }, { today: TODAY })
  assert.equal(second.version, 2, 'a tags only change still adds 1')
  assert.deepEqual(second.profile.skills, [])
  assert.equal((await httpError(saveProfile(t.prisma, v, { ...profileOf(b), version: 1 }, { today: TODAY }))).body.error, 'stale_version')
  assert.deepEqual(await httpError(saveProfile(t.prisma, v, { ...profileOf(b, { birthDate: '2001-01-01' }), version: 2 }, { today: TODAY })), {
    status: 422,
    body: { error: 'invalid', field: 'birth_date' },
  })
  assert.deepEqual(await httpError(saveProfile(t.prisma, v, { ...profileOf(b, { engagementTypeTagIds: [b.pune.id] }), version: 2 }, { today: TODAY })), {
    status: 422,
    body: { error: 'invalid', field: 'engagement_type' },
  })
  const kept = await getOwnProfile(t.prisma, v)
  assert.equal(kept.version, 2, 'refused saves change nothing')
})

test('AC-8: turning profile consent off withdraws both, blocks saves and applying; turning it on again works', async () => {
  const b = await base()
  const u = await person(uniq('off'))
  const v = await viewerOf(u.id)
  await saveProfile(t.prisma, v, profileOf(b, { consentProfile: true, consentShare: true }), { today: TODAY })
  // Sharing needs the profile consent.
  const off = await setConsent(t.prisma, v, { purpose: 'profile_processing', granted: false })
  assert.deepEqual(off.consents, [])
  assert.deepEqual(off.missing, ['consent'])
  assert.deepEqual(await httpError(setConsent(t.prisma, v, { purpose: 'share_with_employers', granted: true })), { status: 422, body: { error: 'consent_required' } })
  assert.deepEqual(await httpError(saveProfile(t.prisma, v, { ...profileOf(b), version: 1 }, { today: TODAY })), { status: 422, body: { error: 'consent_required' } })
  assert.deepEqual(await httpError(apply(t.prisma, await viewerOf(u.id), { ref: b.job.ref }, { today: TODAY })), {
    status: 422,
    body: { error: 'profile_required', missing: ['consent'] },
  })
  const on = await setConsent(t.prisma, v, { purpose: 'profile_processing', granted: true })
  assert.equal(on.ready, true)
  const app = await apply(t.prisma, await viewerOf(u.id), { ref: b.job.ref }, { today: TODAY })
  assert.equal(app.status, 'applied')
})

test('AC-6 (tags): public skill lists show only skills on public jobs, plus the person own', async () => {
  const b = await base()
  // Spec 0013: an approved skill is offered to everyone. This skill stands for one used only on a hidden job, so it is not approved.
  await t.prisma.tag.update({ where: { id: b.hidden.id }, data: { approvedAt: null } })
  const guest = await listPublicTags(t.prisma, null, { kind: 'skill' })
  assert.deepEqual(guest.map((x) => x.slug), ['billing'])
  const u = await person(uniq('tags'))
  const v = await viewerOf(u.id)
  await saveProfile(t.prisma, v, profileOf(b, { consentProfile: true }), { today: TODAY })
  await t.prisma.profileTag.create({ data: { profileId: (await t.prisma.candidateProfile.findUnique({ where: { userId: u.id } })).id, tagId: b.hidden.id } })
  const own = await listPublicTags(t.prisma, v, { kind: 'skill' })
  assert.deepEqual(own.map((x) => x.slug).sort(), ['billing', 'secret_skill'])
  // Approving it (an admin or HR did) offers it to everyone, jobs or not.
  await t.prisma.tag.update({ where: { id: b.hidden.id }, data: { approvedAt: new Date() } })
  assert.deepEqual((await listPublicTags(t.prisma, null, { kind: 'skill' })).map((x) => x.slug).sort(), ['billing', 'secret_skill'])
  assert.deepEqual((await listPublicTags(t.prisma, null, { kind: 'skill', scope: 'jobs' })).map((x) => x.slug), ['billing'])
  await t.prisma.tag.update({ where: { id: b.hidden.id }, data: { approvedAt: null } })
  assert.ok((await listPublicTags(t.prisma, null, { kind: 'engagement_type' })).length >= 10)
  assert.equal(await listPublicTags(t.prisma, null, { kind: 'industry' }), null)
})

test('AC-18, AC-19: HR moves an applicant along, sees the profile only with consent, and stale moves fail', async () => {
  const b = await base()
  const u = await person(uniq('mover'))
  const v = await viewerOf(u.id)
  await saveProfile(t.prisma, v, profileOf(b, { headline: 'Cashier', consentProfile: true }), { today: TODAY })
  const app = await apply(t.prisma, await viewerOf(u.id), { ref: b.job.ref, note: 'Ready' }, { today: TODAY })
  const owner = await viewerOf((await t.prisma.user.findFirst({ where: { email: OWNER_EMAIL } })).id)
  const hrUser = await person(uniq('hr'))
  await grantRole(t.prisma, owner, { userId: hrUser.id, role: 'hr' })
  const hr = await viewerOf(hrUser.id)

  const list = await listApplicantsForHr(t.prisma, hr, { ref: b.job.ref })
  const row = list.items.find((i) => i.applicationId === app.id)
  assert.equal(row.profile.headline, 'Cashier')
  assert.deepEqual(row.profile.skills.map((s) => s.slug), ['billing'])
  assert.equal(row.profile.birthDate, undefined)
  assert.equal(row.version, 1)
  const viewed = await t.prisma.activityLog.findFirst({ where: { entityId: app.id, action: 'viewed' }, orderBy: { id: 'desc' } })
  assert.equal(viewed.field, 'email,phone,profile')

  assert.deepEqual(await httpError(setApplicationStatus(t.prisma, hr, { id: app.id, version: 1, status: 'selected' })), {
    status: 422,
    body: { error: 'transition_not_allowed' },
  })
  const shortlisted = await setApplicationStatus(t.prisma, hr, { id: app.id, version: 1, status: 'shortlisted' })
  assert.deepEqual([shortlisted.status, shortlisted.version], ['shortlisted', 2])
  assert.equal((await httpError(setApplicationStatus(t.prisma, hr, { id: app.id, version: 1, status: 'interviewing', interviewAt: '2026-12-10T05:30:00.000Z' }))).body.error, 'stale_version')
  // Spec 0010 AC-6: Interviewing needs a valid date and time, which is stored.
  assert.equal((await httpError(setApplicationStatus(t.prisma, hr, { id: app.id, version: 2, status: 'interviewing' }))).body.field, 'interview_at')
  assert.equal((await httpError(setApplicationStatus(t.prisma, hr, { id: app.id, version: 2, status: 'interviewing', interviewAt: 'next week' }))).body.field, 'interview_at')
  const inInterview = await setApplicationStatus(t.prisma, hr, { id: app.id, version: 2, status: 'interviewing', interviewAt: '2026-12-10T05:30:00.000Z' })
  assert.equal(new Date(inInterview.interviewAt).toISOString(), '2026-12-10T05:30:00.000Z')
  const no = await setApplicationStatus(t.prisma, hr, { id: app.id, version: 3, status: 'rejected', reason: 'Filled internally' })
  assert.deepEqual([no.status, no.statusReason], ['rejected', 'Filled internally'])
  const moves = await t.prisma.activityLog.findMany({ where: { entityId: app.id, action: 'status_changed' } })
  assert.ok(moves.length >= 3)
  assert.ok(moves.every((m) => m.actorKind === 'hr'))

  // The candidate reads the new status; a candidate cannot move it.
  const mine = await listOwn(t.prisma, await viewerOf(u.id))
  assert.equal(mine.items.find((a) => a.id === app.id).status, 'rejected')
  assert.equal((await httpError(setApplicationStatus(t.prisma, await viewerOf(u.id), { id: app.id, version: 4, status: 'shortlisted' }))).status, 403)

  // Consent off: HR keeps contact and note but loses the profile.
  await setConsent(t.prisma, v, { purpose: 'profile_processing', granted: false })
  const after = (await listApplicantsForHr(t.prisma, hr, { ref: b.job.ref })).items.find((i) => i.applicationId === app.id)
  assert.equal(after.profile, null)
  assert.equal(after.note, 'Ready')
})

async function boardJobs() {
  const b = await base()
  if (b.board) return b.board
  const adminV = b.adminV
  const delhi = await createTag(t.prisma, adminV, { kind: 'city', slug: 'delhi', label: 'Delhi' })
  const types = await listTags(t.prisma, { kind: 'engagement_type' })
  const freelance = types.find((x) => x.slug === 'freelance')
  const mk = (over) =>
    createJob(t.prisma, adminV, { description: 'Work', engagementTypeTagId: b.partTime.id, workMode: 'on_site', cityTagId: b.pune.id, pinCode: '411001', visible: true, active: true, masked: false, ...over }, { today: TODAY })
  const masked = await mk({ title: 'Courier rider', companyName: 'Zeta Couriers', description: 'Ride for Zeta Couriers', masked: true, payMinPaise: 60000, payMaxPaise: 80000, payUnit: 'day' })
  const remote = await mk({ title: 'Remote designer', companyName: 'Pixel Co', engagementTypeTagId: freelance.id, workMode: 'remote', cityTagId: null, pinCode: null, skillTagIds: [b.billing.id] })
  const far = await mk({ title: 'Delhi cashier', companyName: 'North Shop', cityTagId: delhi.id, skillTagIds: [b.billing.id], payMinPaise: 1500000, payUnit: 'month' })
  b.board = { delhi, freelance, masked, remote, far }
  return b.board
}
const refsOf = (page) => page.items.map((i) => i.ref)

test('spec 0011 AC-13: only HR finds a masked company by its real name; others still see the name on the job', async () => {
  const j = await boardJobs()
  const guest = await listPublicJobs(t.prisma, { today: TODAY, filters: parse('q=zeta') })
  assert.deepEqual(refsOf(guest), [])
  assert.doesNotMatch(JSON.stringify(await listPublicJobs(t.prisma, { today: TODAY, filters: parse('q=courier') })), /zeta/i)
  const { user: typed } = await signInWithTypedEmail(t.prisma, { email: uniq('typed'), name: 'Typed', phone: `+9177${String(++n).padStart(8, '0')}`, msg91Verified: true })
  const verified = await viewerOf((await person(uniq('verified'))).id)
  for (const viewer of [await viewerOf(typed.id), verified]) {
    for (const q of ['q=zeta', 'q=zeta+couriers']) {
      assert.deepEqual(refsOf(await listForSignedIn(t.prisma, viewer, { today: TODAY, filters: parse(q) })), [])
    }
  }
  // The title still finds it, and a signed in person sees the real name (spec 0007 AC-17).
  const byTitle = await listForSignedIn(t.prisma, verified, { today: TODAY, filters: parse('q=courier') })
  assert.equal(byTitle.items.find((i) => i.ref === j.masked.ref).company, 'Zeta Couriers')
  const found = await listForSignedIn(t.prisma, (await base()).adminV, { today: TODAY, filters: parse('q=zeta') })
  assert.deepEqual(refsOf(found), [j.masked.ref])
})

test('AC-3, AC-5, AC-6: filters combine on both paths, typo search works, unknown slugs answer 400', async () => {
  const j = await boardJobs()
  const verified = await viewerOf((await person(uniq('filters'))).id)
  const same = async (q, want) => {
    const g = refsOf(await listPublicJobs(t.prisma, { today: TODAY, filters: parse(q) })).sort()
    const s = refsOf(await listForSignedIn(t.prisma, verified, { today: TODAY, filters: parse(q) })).sort()
    assert.deepEqual(g, [...want].sort(), `guest ${q}`)
    assert.deepEqual(s, [...want].sort(), `signed in ${q}`)
  }
  await same('city=delhi', [j.far.ref])
  await same('mode=remote', [j.remote.ref])
  await same('type=freelance', [j.remote.ref])
  await same('skill=billing&city=delhi', [j.far.ref])
  await same('pay=500&unit=day', [j.masked.ref])
  await same('pay=900&unit=day', [])
  await same('pay=10000&unit=month', [j.far.ref])
  await same('q=cashir', [j.far.ref])
  assert.deepEqual(await httpError(assertFilterSlugs(t.prisma, parse('city=atlantis'))), { status: 400, body: { error: 'invalid', field: 'city' } })
  assert.deepEqual(await httpError(assertFilterSlugs(t.prisma, parse('skill=billing&skill=nope'))), { status: 400, body: { error: 'invalid', field: 'skill' } })
})

test('AC-14 to AC-16: two candidates get different ranked matches with reasons; applied jobs drop out; paging is stable', async () => {
  const b = await base()
  const j = await boardJobs()
  const pune = await viewerOf((await person(uniq('punec'))).id)
  await saveProfile(t.prisma, pune, profileOf(b, { consentProfile: true }), { today: TODAY })
  const remoteOnly = await viewerOf((await person(uniq('remotec'))).id)
  await saveProfile(t.prisma, remoteOnly, profileOf(b, { workMode: 'remote', cityTagId: null, pinCode: null, engagementTypeTagIds: [j.freelance.id], skillTagIds: [b.billing.id], consentProfile: true }), { today: TODAY })

  const mp = await matchContextFor(t.prisma, pune)
  assert.equal(mp.state, 'ok')
  const punePage = await listForSignedIn(t.prisma, pune, { today: TODAY, match: mp.match })
  assert.equal(refsOf(punePage)[0], b.job.ref, 'the job sharing a skill ranks first')
  assert.ok(!refsOf(punePage).includes(j.far.ref), 'another city is out')
  assert.ok(!refsOf(punePage).includes(j.remote.ref), 'a type they do not want is out')
  assert.equal(punePage.items[0].matchReason, 'Matches: Part time, Pune, 1 skill')

  const mr = await matchContextFor(t.prisma, remoteOnly)
  const remotePage = await listForSignedIn(t.prisma, remoteOnly, { today: TODAY, match: mr.match })
  assert.deepEqual(refsOf(remotePage), [j.remote.ref])
  assert.equal(remotePage.items[0].matchReason, 'Matches: Freelance, Remote, 1 skill')

  // Paging one at a time returns each job once; a plain cursor in match mode answers 400.
  const seen = []
  let cursor
  do {
    const page = await listForSignedIn(t.prisma, pune, { today: TODAY, match: mp.match, limit: 1, cursor })
    seen.push(...refsOf(page))
    cursor = page.nextCursor
  } while (cursor)
  assert.deepEqual(seen, refsOf(punePage))
  const plain = await listPublicJobs(t.prisma, { today: TODAY, limit: 1 })
  assert.equal((await httpError(listForSignedIn(t.prisma, pune, { today: TODAY, match: mp.match, cursor: plain.nextCursor }))).status, 400)

  // Applying drops the job; consent off gives the consent state.
  await apply(t.prisma, await viewerOf(pune.userId), { ref: b.job.ref }, { today: TODAY })
  const after = await matchContextFor(t.prisma, await viewerOf(pune.userId))
  assert.ok(!refsOf(await listForSignedIn(t.prisma, pune, { today: TODAY, match: after.match })).includes(b.job.ref))
  await setConsent(t.prisma, pune, { purpose: 'profile_processing', granted: false })
  assert.deepEqual(await matchContextFor(t.prisma, pune), { state: 'consent_withdrawn', missing: ['consent'] })
  const fresh = await viewerOf((await person(uniq('freshc'))).id)
  assert.equal((await matchContextFor(t.prisma, fresh)).state, 'incomplete')
})

function memoryStorage() {
  const objects = new Map()
  return {
    bucket: 'test-bucket',
    objects,
    async put(key, body) {
      objects.set(key, Buffer.from(body))
    },
    async get(key) {
      if (!objects.has(key)) throw new Error('missing')
      return objects.get(key)
    },
    async remove(key) {
      objects.delete(key)
    },
  }
}
const pdf = (text) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`)

test('AC-12, AC-19: résumé upload, replace, HR download logged, hidden after consent off, removed', async () => {
  const b = await base()
  const storage = memoryStorage()
  const u = await person(uniq('cv'), { name: 'Ravi Kumar' })
  const v = await viewerOf(u.id)
  assert.deepEqual(await httpError(uploadResume(t.prisma, v, { buffer: pdf('one'), storage })), { status: 422, body: { error: 'profile_required', missing: [] } })
  await saveProfile(t.prisma, v, profileOf(b, { name: 'Ravi Kumar', consentProfile: true }), { today: TODAY })
  assert.deepEqual(await httpError(uploadResume(t.prisma, v, { buffer: Buffer.from('\x89PNG fake'), storage })), { status: 415, body: { error: 'not_pdf' } })
  assert.equal((await httpError(uploadResume(t.prisma, v, { buffer: Buffer.alloc(RESUME_MAX_BYTES + 1, 0x25), storage }))).status, 413)

  const first = await uploadResume(t.prisma, v, { buffer: pdf('one'), storage })
  assert.ok(first.sizeBytes > 0)
  const firstKey = [...storage.objects.keys()][0]
  assert.equal(first.fileName, null, 'no name sent, none kept')
  const second = await uploadResume(t.prisma, v, { buffer: pdf('two'), fileName: 'C:\\Users\\ravi\\Ravi CV 2026.pdf', storage })
  assert.equal(second.fileName, 'Ravi CV 2026.pdf', 'the picked name comes back, without its folders')
  assert.equal((await getOwnProfile(t.prisma, v)).resume.fileName, 'Ravi CV 2026.pdf')
  assert.equal(storage.objects.size, 1, 'the old object is deleted after the new one is in place')
  assert.ok(!storage.objects.has(firstKey))
  assert.equal(await t.prisma.file.count({ where: { uploadedById: u.id, deletedAt: null } }), 1)
  const own = await getOwnResume(t.prisma, v, { storage })
  assert.match(own.body.toString(), /two/)
  assert.equal(own.fileName, 'Resume-Ravi.pdf')

  const app = await apply(t.prisma, await viewerOf(u.id), { ref: b.job.ref }, { today: TODAY })
  const owner = await viewerOf((await t.prisma.user.findFirst({ where: { email: OWNER_EMAIL } })).id)
  const hrUser = await person(uniq('hrcv'))
  await grantRole(t.prisma, owner, { userId: hrUser.id, role: 'hr' })
  const hr = await viewerOf(hrUser.id)
  const got = await getApplicantResume(t.prisma, hr, app.id, { storage })
  assert.match(got.body.toString(), /two/)
  const logged = await t.prisma.activityLog.findMany({ where: { entityId: app.id, action: 'viewed', field: 'resume' } })
  assert.equal(logged.length, 1)
  assert.equal((await httpError(getApplicantResume(t.prisma, v, app.id, { storage }))).status, 403, 'a candidate cannot use the HR path')
  const other = await viewerOf((await person(uniq('othercv'))).id)
  assert.equal((await httpError(getOwnResume(t.prisma, other, { storage }))).status, 404)

  await setConsent(t.prisma, v, { purpose: 'profile_processing', granted: false })
  assert.equal((await httpError(getApplicantResume(t.prisma, hr, app.id, { storage }))).status, 404)
  await setConsent(t.prisma, v, { purpose: 'profile_processing', granted: true })
  await removeResume(t.prisma, v, { storage })
  assert.equal(storage.objects.size, 0)
  assert.equal(await t.prisma.file.count({ where: { uploadedById: u.id, originalName: { not: null } } }), 0, 'deleted files keep no name')
  // The log says the name changed, never what it was.
  const nameRows = await t.prisma.activityLog.findMany({ where: { entityType: 'file', field: 'original_name' } })
  assert.ok(nameRows.length > 0, 'the change is logged')
  assert.ok(nameRows.every((r) => r.oldValue === null && r.newValue === null), 'without the name itself')
  assert.equal((await httpError(getOwnResume(t.prisma, v, { storage }))).status, 404)
})

test('a résumé file name is stored without paths or hidden characters, and kept short', () => {
  assert.equal(cleanFileName('../../etc/cv.pdf'), 'cv.pdf')
  assert.equal(cleanFileName('cv\u202Efdp.exe\u0000'), 'cvfdp.exe')
  assert.equal(cleanFileName('   '), null)
  assert.equal(cleanFileName(undefined), null)
  assert.equal(Array.from(cleanFileName(`${'a'.repeat(300)}.pdf`)).length, 120)
})
