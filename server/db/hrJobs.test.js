// Spec 0007 (Jira YW-4): HR role, bulk import, HR editing, visibility, database masking, apply.
// PGlite (Postgres 19) as role yzi_app, every migration applied as yzi_owner. Each test names the
// acceptance criteria it covers. Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { setBirthDate, signInWithGoogle, signInWithTypedEmail } from './users.js'
import { grantRole, listAdmins, revokeAdmin } from './admins.js'
import { createTag, listTags } from './tags.js'
import { createJob, getJobForHr, listApplicantsForHr, listJobsForHr, updateJob } from './jobs.js'
import { getImport, importErrorsCsv, importJobs, listImports } from './jobImports.js'
import { getPublicJob, listPublicJobs } from './publicJobs.js'
import { getByRef } from './opportunities.js'
import { apply, hasApplied } from './applications.js'
import { saveProfile } from './candidateProfile.js'
import { listActivity } from './activity.js'
import { changeStatus } from './status.js'
import { updateEmployer } from './employers.js'
import { toHttpError } from './errors.js'
import { ImportFileError } from '../../netlify/lib/marketplace/jobImport.js'

const TODAY = '2026-11-29'
const OWNER_EMAIL = 'owner@hr.test'
const ownerEmails = new Set([OWNER_EMAIL])

let t
let n = 0
const uniq = (label) => `${label}${++n}@hr.test`
before(async () => {
  t = await createTestDb()
})
after(async () => {
  await t?.close()
})

const viewerOf = (userId, method = 'google') => resolveViewer(t.prisma, { userId, issuedAt: Date.now(), method }, { ownerEmails })
let phones = 0
const nextPhone = () => `+918${String(++phones).padStart(9, '0')}`

async function httpError(promise) {
  try {
    await promise
  } catch (err) {
    if (err instanceof ImportFileError) return { status: 422, body: { error: err.code, headers: err.headers } }
    const mapped = toHttpError(err)
    if (!mapped) throw err
    return mapped
  }
  assert.fail('expected the call to fail')
}

async function person(email, { verified = true, birthDate = '1995-06-15', name = 'Meera' } = {}) {
  const { user } = verified
    ? await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
    : await signInWithTypedEmail(t.prisma, { email, name, phone: nextPhone(), msg91Verified: true })
  if (birthDate) await setBirthDate(t.prisma, await viewerOf(user.id), birthDate, { today: TODAY })
  return user
}

let shared
async function base() {
  if (shared) return shared
  const owner = await person(OWNER_EMAIL)
  const ownerV = await viewerOf(owner.id)
  const hrUser = await person(uniq('hr'))
  await grantRole(t.prisma, ownerV, { email: hrUser.email, role: 'hr' })
  const hrV = await viewerOf(hrUser.id)
  const adminUser = await person(uniq('admin'))
  await grantRole(t.prisma, ownerV, { userId: adminUser.id, role: 'admin' })
  const adminV = await viewerOf(adminUser.id)
  const pune = await createTag(t.prisma, adminV, { kind: 'city', slug: 'pune', label: 'Pune' })
  const skill = await createTag(t.prisma, adminV, { kind: 'skill', slug: 'billing', label: 'Billing' })
  const [fullTime] = (await listTags(t.prisma, { kind: 'engagement_type' })).filter((x) => x.slug === 'full_time')
  const candidate = await person(uniq('cand'))
  const candidateV = await viewerOf(candidate.id)
  shared = { owner, ownerV, hrUser, hrV, adminUser, adminV, pune, skill, fullTime, candidate, candidateV }
  return shared
}

const HEADER = 'title,company_name,description,engagement_type,work_mode,city,masked,pay_min,pay_max,pay_unit,skills,apply_by'
const csv = (...lines) => Buffer.from([HEADER, ...lines].join('\n'), 'utf8')

// ---------------------------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------------------------

test('AC-1: an HR grant gives HR rights only, never admin; owners change and revoke roles', async () => {
  const b = await base()
  assert.equal(b.hrV.isHr, true)
  assert.equal(b.hrV.isAdmin, false)
  assert.equal(b.hrV.canManageJobs, true)
  assert.equal(b.adminV.isAdmin, true)
  assert.equal(b.adminV.canManageJobs, true)
  // HR cannot read the activity log (admin only in spec 0006).
  assert.deepEqual(await httpError(listActivity(t.prisma, b.hrV, {})), { status: 403, body: { error: 'forbidden' } })
  // HR cannot grant.
  assert.deepEqual((await httpError(grantRole(t.prisma, b.hrV, { email: b.candidate.email, role: 'hr' }))).status, 403)
  // Spec 0013 AC-12: a typed email account takes the grant but has no rights until Google proves the email.
  const typed = await person(uniq('typed'), { verified: false })
  await grantRole(t.prisma, b.ownerV, { email: typed.email, role: 'hr' })
  assert.equal((await viewerOf(typed.id)).isHr, false)
  assert.equal((await viewerOf(typed.id)).canManageJobs, false)
  // An unknown user id is still a 404.
  assert.equal((await httpError(grantRole(t.prisma, b.ownerV, { userId: '00000000-0000-7000-8000-000000000000', role: 'hr' }))).status, 404)
  // Change a role: HR → admin → revoked, one active grant each time.
  const x = await person(uniq('switch'))
  await grantRole(t.prisma, b.ownerV, { email: x.email, role: 'hr' })
  await grantRole(t.prisma, b.ownerV, { email: x.email, role: 'admin' })
  assert.equal((await viewerOf(x.id)).isAdmin, true)
  assert.equal((await listAdmins(t.prisma, b.ownerV)).filter((g) => g.userId === x.id).length, 1)
  assert.equal((await httpError(grantRole(t.prisma, b.ownerV, { email: x.email, role: 'admin' }))).status, 409)
  await revokeAdmin(t.prisma, b.ownerV, { userId: x.id }, { ownerEmails })
  assert.equal((await viewerOf(x.id)).canManageJobs, false)
  // An owner signed in by WhatsApp cannot grant.
  const ownerByPhone = await viewerOf(b.owner.id, 'phone')
  assert.equal((await httpError(grantRole(t.prisma, ownerByPhone, { email: x.email, role: 'hr' }))).status, 403)
})

test('spec 0013 AC-12: a role can be given to an email with no account; it works after that email signs in with Google', async () => {
  const b = await base()
  const email = uniq('invitee')
  const grant = await grantRole(t.prisma, b.ownerV, { email, role: 'hr' })
  assert.ok(grant.id)
  // The waiting account exists, has no Google sub and no proven email, so no rights yet.
  const waiting = await t.prisma.user.findUnique({ where: { email } })
  assert.equal(waiting.googleSub, null)
  assert.equal(waiting.emailVerifiedAt, null)
  const before = await viewerOf(waiting.id)
  assert.equal(before.isHr, false)
  assert.equal(before.canManageJobs, false)
  const listed = (await listAdmins(t.prisma, b.ownerV)).find((g) => g.userId === waiting.id)
  assert.equal(listed.role, 'hr')
  assert.equal(listed.emailVerified, false)
  // A typed email sign in opens the account (AC-13 is relaxed: the owner asked for it) but gives no rights.
  const typed = await signInWithTypedEmail(t.prisma, { email, name: 'Raksha', phone: nextPhone(), msg91Verified: true })
  assert.equal(typed.user.id, waiting.id)
  assert.equal((await viewerOf(waiting.id, 'phone')).canManageJobs, false)
  // First Google sign in for that exact email: the phone on file must be confirmed or removed, then HR works at once.
  const claim = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name: 'Raksha', phoneOnFile: { remove: true } })
  assert.equal(claim.user.id, waiting.id)
  const after = await viewerOf(waiting.id)
  assert.equal(after.isHr, true)
  assert.equal(after.canManageJobs, true)
  assert.equal((await listAdmins(t.prisma, b.ownerV)).find((g) => g.userId === waiting.id).emailVerified, true)
  // Removing it works as for any role, and only owners can invite.
  await revokeAdmin(t.prisma, b.ownerV, { userId: waiting.id }, { ownerEmails })
  assert.equal((await viewerOf(waiting.id)).canManageJobs, false)
  assert.equal((await httpError(grantRole(t.prisma, b.hrV, { email: uniq('other'), role: 'hr' }))).status, 403)
  // A mistyped email is rejected before anything is created.
  assert.equal((await httpError(grantRole(t.prisma, b.ownerV, { email: 'not-an-email', role: 'hr' }))).status, 422)
})

// ---------------------------------------------------------------------------------------------
// YW-1: import
// ---------------------------------------------------------------------------------------------

test('AC-3, AC-5, AC-6, AC-8: a valid CSV imports with safe defaults, employers and skill tags made (cities must exist)', async () => {
  const b = await base()
  await createTag(t.prisma, b.adminV, { kind: 'city', slug: 'nashik', label: 'Nashik', state: 'Maharashtra' })
  const res = await importJobs(t.prisma, b.hrV, {
    fileName: 'jobs.csv',
    buffer: csv(
      'Cashier,Fresh Mart Pvt Ltd,Billing at the counter,Full time,On site,Pune,Yes,"18,000",22000,month,Billing; Customer care,2026-12-31',
      'Rider,Speedy Logistics,Deliver parcels,part-time,onsite,Nashik,No,,,,,',
      'Writer,Remote Words,Write blogs,Freelance,Remote,,,,,,,',
    ),
  })
  assert.deepEqual({ imported: res.imported, failed: res.failed, rowCount: res.rowCount }, { imported: 3, failed: 0, rowCount: 3 })
  const rows = await t.prisma.opportunity.findMany({ where: { importRunId: res.runId }, orderBy: { title: 'asc' } })
  for (const r of rows) {
    assert.equal(r.active, true)
    assert.equal(r.visible, false)
    assert.equal(r.status, 'open')
    assert.equal(r.maskedCompanyName, '********')
  }
  const byTitle = Object.fromEntries(rows.map((r) => [r.title, r]))
  assert.equal(byTitle.Cashier.masked, true)
  assert.equal(byTitle.Cashier.companyName, 'Fresh Mart Pvt Ltd')
  assert.equal(byTitle.Cashier.payMinPaise, 1_800_000)
  assert.equal(byTitle.Rider.masked, false)
  assert.equal(byTitle.Writer.masked, true, 'blank Masked means true')
  assert.equal(byTitle.Writer.cityTagId, null)
  const employer = await t.prisma.employer.findUnique({ where: { id: byTitle.Rider.employerId } })
  assert.equal(employer.approvalStatus, 'approved')
  assert.ok(await t.prisma.tag.findFirst({ where: { kind: 'city', label: 'Nashik' } }), 'a new city tag')
  assert.ok(await t.prisma.tag.findFirst({ where: { kind: 'skill', label: 'Customer care' } }), 'a new skill tag')
  const run = await getImport(t.prisma, b.hrV, res.runId)
  assert.equal(run.imported, 3)
  assert.equal((await listImports(t.prisma, b.hrV)).items[0].id, res.runId)
})

test('AC-6, AC-7, AC-8, AC-9: a mixed file saves the valid rows and logs every failure by row', async () => {
  const b = await base()
  await importJobs(t.prisma, b.hrV, { fileName: 'first.csv', buffer: csv('Packer,Box Co,Pack boxes,Full time,On site,Pune,,,,,,') })
  const lines = []
  for (let i = 1; i <= 10; i++) lines.push(`Valid ${i},Box Co,Do task ${i},Contract,Hybrid,Pune,No,,,,,`)
  lines.push('Packer,box  co,Pack again,Full time,On site,pune,,,,,,') // row 12: duplicate of an existing job
  lines.push('Valid 1,Box Co,Same as row 2,Contract,Hybrid,Pune,No,,,,,') // row 13: duplicate inside the file
  lines.push('No company,,Something,Full time,On site,Pune,,,,,,') // row 14
  lines.push('Bad mask,Box Co,Something,Full time,On site,Pune,Maybe,,,,,') // row 15
  lines.push('Bad type,Box Co,Something,Gig work,On site,Pune,,,,,,') // row 16
  lines.push('"Multi line","Box Co","Line one\nline two",Full time,On site,Pune,,,,,,') // row 17 (valid)
  lines.push('Bad pay,Box Co,Something,Full time,On site,Pune,,12.5,,month,,') // row 18
  lines.push('No city,Box Co,Something,Full time,On site,,,,,,,') // row 19
  const res = await importJobs(t.prisma, b.hrV, { fileName: 'mixed.csv', buffer: csv(...lines) })
  assert.equal(res.imported, 11)
  assert.equal(res.failed, 7)
  const run = await getImport(t.prisma, b.hrV, res.runId)
  assert.deepEqual(
    run.errors.map((e) => e.row),
    [12, 13, 14, 15, 16, 18, 19],
  )
  assert.match(run.errors[0].reason, /^Duplicate of job #\d+$/)
  assert.equal(run.errors[1].reason, 'Duplicate of row 2')
  assert.match(run.errors[3].reason, /^masked:/)
  assert.ok(!run.errors.some((e) => e.reason.includes('Maybe')), 'reasons never echo a cell')
  assert.deepEqual(res.top.map((e) => e.row), [12, 13, 14, 15, 16])
  const file = await importErrorsCsv(t.prisma, b.hrV, res.runId)
  assert.ok(file.body.startsWith('\uFEFF"row","reason"'))
  assert.equal(file.fileName, 'mixed-errors.csv')
})

test('AC-4: files refused as a whole write nothing and store no run', async () => {
  const b = await base()
  const before = await t.prisma.jobImportRun.count()
  const cases = [
    [Buffer.alloc(0), 'file_empty'],
    [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]), 'file_type'],
    [Buffer.from('title,company\nA,B\n', 'latin1'), 'missing_headers'],
    [Buffer.from(`${HEADER}\n`, 'utf8'), 'file_no_rows'],
    [Buffer.from([0x74, 0x69, 0x74, 0x6c, 0x65, 0x0a, 0xa3, 0x31]), 'file_encoding'],
    [Buffer.from(`${HEADER},Title\nA,B,C,D,E,F,,,,,,,\n`, 'utf8'), 'duplicate_headers'],
  ]
  for (const [buffer, code] of cases) {
    assert.equal((await httpError(importJobs(t.prisma, b.hrV, { fileName: 'x.csv', buffer }))).body.error, code, code)
  }
  assert.equal((await httpError(importJobs(t.prisma, b.hrV, { fileName: 'x.txt', buffer: csv('A,B,C,Full time,Remote,,,,,,,') }))).body.error, 'file_type')
  const many = Array.from({ length: 5001 }, (_, i) => `T${i},Co,D,Full time,Remote,,,,,,,`)
  assert.equal((await httpError(importJobs(t.prisma, b.hrV, { fileName: 'big.csv', buffer: csv(...many) }))).body.error, 'file_too_many_rows')
  assert.equal(await t.prisma.jobImportRun.count(), before)
  // Not HR.
  assert.equal((await httpError(importJobs(t.prisma, b.candidateV, { fileName: 'x.csv', buffer: csv('A,B,C,Full time,Remote,,,,,,,') }))).status, 403)
})

// ---------------------------------------------------------------------------------------------
// YW-2: HR editing
// ---------------------------------------------------------------------------------------------

test('AC-10, AC-11, AC-7: HR edits fields and switches; renames move one job; duplicates and rules refused', async () => {
  const b = await base()
  const job = await createJob(t.prisma, b.hrV, {
    title: 'Store helper',
    description: 'Help in the store',
    companyName: 'Corner Shop',
    engagementTypeTagId: b.fullTime.id,
    cityTagId: b.pune.id,
    workMode: 'on_site',
  })
  assert.deepEqual([job.active, job.visible, job.masked, job.status], [true, false, true, 'open'])
  const other = await createJob(t.prisma, b.hrV, {
    title: 'Store manager',
    description: 'Run the store',
    companyName: 'corner  shop',
    engagementTypeTagId: b.fullTime.id,
    cityTagId: b.pune.id,
    workMode: 'on_site',
  })
  assert.equal(other.employer.id, job.employer.id, 'same employer by normalised name')

  const shown = await updateJob(t.prisma, b.hrV, { ref: job.ref, version: job.version, data: { visible: true, masked: false, pinCode: '411001' } })
  assert.deepEqual([shown.visible, shown.masked], [true, false])
  assert.ok(shown.publishedAt)
  assert.equal((await httpError(updateJob(t.prisma, b.hrV, { ref: job.ref, version: job.version, data: { title: 'x' } }))).body.error, 'stale_version')

  const moved = await updateJob(t.prisma, b.hrV, { ref: job.ref, version: shown.version, data: { companyName: 'Corner Shop Two' } })
  assert.equal(moved.companyName, 'Corner Shop Two')
  assert.equal(moved.maskedCompanyName, '********')
  assert.equal((await getJobForHr(t.prisma, b.hrV, other.ref)).companyName, 'Corner Shop', 'the other job keeps its employer')

  // A duplicate of a live job.
  assert.deepEqual(
    await httpError(updateJob(t.prisma, b.hrV, { ref: other.ref, version: other.version, data: { title: 'Store helper', companyName: 'Corner Shop Two' } })),
    { status: 409, body: { error: 'duplicate', ref: job.ref } },
  )
  // Filled turns Active off; Active on moves it back to open. Closed cannot be reactivated.
  const filled = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: moved.id, version: moved.version, to: 'filled' })
  assert.equal(filled.active, false)
  const reopened = await updateJob(t.prisma, b.hrV, { ref: job.ref, version: filled.version, data: { active: true } })
  assert.deepEqual([reopened.active, reopened.status], [true, 'open'])
  const closed = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: moved.id, version: reopened.version, to: 'closed' })
  assert.equal((await httpError(updateJob(t.prisma, b.hrV, { ref: job.ref, version: closed.version, data: { active: true } }))).body.error, 'invalid_transition')

  // Renaming an employer updates its jobs' company_name (trigger).
  const employer = await t.prisma.employer.findUnique({ where: { id: other.employer.id } })
  await updateEmployer(t.prisma, b.adminV, { id: employer.id, version: employer.version, data: { name: 'Corner Shop Renamed' } })
  assert.equal((await getJobForHr(t.prisma, b.hrV, other.ref)).companyName, 'Corner Shop Renamed')

  // Not HR.
  assert.equal((await httpError(updateJob(t.prisma, b.candidateV, { ref: other.ref, version: 1, data: { visible: true } }))).status, 403)
  const list = await listJobsForHr(t.prisma, b.hrV, { q: 'store' })
  assert.ok(list.items.length >= 2)
})

// ---------------------------------------------------------------------------------------------
// YW-3: what guests and signed in people see
// ---------------------------------------------------------------------------------------------

async function seedStates(b, tag = '') {
  const make = async (name, data) => {
    const title = `${name}${tag}`
    const j = await createJob(t.prisma, b.hrV, {
      title,
      description: `Join Acme Pvt Ltd as ${title}. Acme is hiring. ACME   PVT LTD pays well.`,
      companyName: 'Acme Pvt Ltd',
      engagementTypeTagId: b.fullTime.id,
      cityTagId: b.pune.id,
      pinCode: '411001',
      workMode: 'on_site',
    })
    return updateJob(t.prisma, b.hrV, { ref: j.ref, version: j.version, data })
  }
  return {
    s1: await make('Acme hidden role', { masked: true }),
    s2a: await make('Expired masked at Acme', { visible: true, active: false, masked: true }),
    s2b: await make('Expired unmasked', { visible: true, active: false, masked: false }),
    s3: await make('Live masked Acme role', { visible: true, masked: true }),
    s4: await make('Live unmasked', { visible: true, masked: false }),
  }
}

test('AC-12, AC-14 to AC-18: the five states for guests, signed in people and HR', async () => {
  const b = await base()
  const s = await seedStates(b)

  // Guests: the view only.
  const page = await listPublicJobs(t.prisma, { limit: 50, today: TODAY })
  const refs = page.items.map((i) => i.ref)
  assert.ok(!refs.includes(s.s1.ref), 'S1 hidden is absent')
  for (const k of ['s2a', 's2b', 's3', 's4']) assert.ok(refs.includes(s[k].ref), k)
  const firstExpired = page.items.findIndex((i) => i.expired)
  assert.ok(page.items.slice(firstExpired).every((i) => i.expired), 'live first, then expired')
  assert.equal((await httpError(getPublicJob(t.prisma, s.s1.ref, { today: TODAY }))).status, 404)

  for (const k of ['s2a', 's3']) {
    const d = await getPublicJob(t.prisma, s[k].ref, { today: TODAY })
    const json = JSON.stringify(d)
    assert.equal(d.company, '********', k)
    assert.ok(!/acme/i.test(json), `${k}: no real name anywhere: ${json}`)
    assert.ok(!('companyName' in d) && !('company_name' in d), k)
    for (const key of ['active', 'visible', 'masked', 'status', 'employerId', 'maskedCompanyName']) assert.ok(!(key in d), `${k} ${key}`)
  }
  assert.equal((await getPublicJob(t.prisma, s.s2a.ref, { today: TODAY })).expired, true)
  assert.equal((await getPublicJob(t.prisma, s.s2a.ref, { today: TODAY })).canApply, false)
  assert.equal((await getPublicJob(t.prisma, s.s4.ref, { today: TODAY })).company, 'Acme Pvt Ltd')
  assert.equal((await getPublicJob(t.prisma, s.s2b.ref, { today: TODAY })).company, 'Acme Pvt Ltd')

  // Signed in non HR: the real name, no switches.
  const seen = await getByRef(t.prisma, b.candidateV, s.s3.ref, { today: TODAY })
  assert.equal(seen.company, 'Acme Pvt Ltd')
  for (const key of ['active', 'visible', 'masked', 'status', 'employerId', 'maskedCompanyName', 'companyName']) assert.ok(!(key in seen), key)
  assert.equal((await httpError(getByRef(t.prisma, b.candidateV, s.s1.ref, { today: TODAY }))).status, 404)

  // HR sees everything.
  const hrView = await getJobForHr(t.prisma, b.hrV, s.s1.ref)
  assert.deepEqual([hrView.visible, hrView.masked, hrView.companyName], [false, true, 'Acme Pvt Ltd'])

  // AC-13: switching Visible off hides it at once.
  await updateJob(t.prisma, b.hrV, { ref: s.s4.ref, version: s.s4.version, data: { visible: false } })
  assert.equal((await httpError(getPublicJob(t.prisma, s.s4.ref, { today: TODAY }))).status, 404)

  // A past apply_by makes a job expired for everyone (India time).
  // Spec 0020 (AC-11): apply by is set from that day on, so set it on 27 Nov and read it on the 29th.
  const dated = await updateJob(t.prisma, b.hrV, { ref: s.s3.ref, version: s.s3.version, data: { applyBy: '2026-11-28' } }, { today: '2026-11-27' })
  assert.equal((await getPublicJob(t.prisma, s.s3.ref, { today: TODAY })).expired, true)
  assert.equal((await getPublicJob(t.prisma, s.s3.ref, { today: '2026-11-28' })).expired, false)
  await updateJob(t.prisma, b.hrV, { ref: s.s3.ref, version: dated.version, data: { applyBy: null } })
})

test('AC-16: whole words only, regex characters taken literally', async () => {
  const b = await base()
  const j = await createJob(t.prisma, b.hrV, {
    title: 'Salesforce admin',
    description: 'Sales team needs a Salesforce admin. Sales (India) is great.',
    companyName: 'Sales (India)',
    engagementTypeTagId: b.fullTime.id,
    workMode: 'remote',
    visible: true,
  })
  const d = await getPublicJob(t.prisma, j.ref, { today: TODAY })
  assert.equal(d.title, 'Salesforce admin')
  assert.equal(d.description, 'Sales team needs a Salesforce admin. ******** is great.')
})

test('AC-19, AC-21 (spec 0008 AC-13): apply order, profile first, HR sees applicants', async () => {
  const b = await base()
  const s = await seedStates(b, ' B')
  const newbie = await person(uniq('newbie'), { birthDate: null, name: '' })
  const v = await viewerOf(newbie.id)

  assert.equal((await httpError(apply(t.prisma, v, { ref: s.s1.ref }, { today: TODAY }))).status, 404)
  assert.deepEqual(await httpError(apply(t.prisma, v, { ref: s.s2a.ref }, { today: TODAY })), { status: 403, body: { error: 'not_open' } })
  assert.deepEqual(await httpError(apply(t.prisma, v, { ref: s.s3.ref }, { today: TODAY })), {
    status: 422,
    body: { error: 'profile_required', missing: ['name', 'birth_date', 'work_mode', 'pin_code', 'city', 'engagement_type', 'consent'] },
  })

  const profile = { name: 'Ravi', birthDate: '2000-01-01', workMode: 'on_site', pinCode: '411001', cityTagId: b.pune.id, engagementTypeTagIds: [b.fullTime.id] }
  // No consent: nothing is written.
  assert.deepEqual(await httpError(saveProfile(t.prisma, v, profile, { today: TODAY })), { status: 422, body: { error: 'consent_required' } })
  // Under 18: refused, nothing saved.
  assert.equal((await httpError(saveProfile(t.prisma, v, { ...profile, birthDate: '2010-01-01', consentProfile: true }, { today: TODAY }))).body.error, 'age_rule')
  const untouched = await t.prisma.user.findUnique({ where: { id: newbie.id }, include: { candidateProfile: true, consents: true } })
  assert.equal(untouched.birthDate, null)
  assert.equal(untouched.name, '')
  assert.equal(untouched.candidateProfile, null)
  assert.equal(untouched.consents.length, 0)

  const saved = await saveProfile(t.prisma, v, { ...profile, consentProfile: true }, { today: TODAY })
  assert.equal(saved.ready, true)
  const app = await apply(t.prisma, await viewerOf(newbie.id), { ref: s.s3.ref, note: 'Keen' }, { today: TODAY })
  assert.ok(app.id)
  const after = await viewerOf(newbie.id)
  assert.equal(await hasApplied(t.prisma, after, s.s3.id), true)
  assert.equal((await httpError(apply(t.prisma, after, { ref: s.s3.ref }, { today: TODAY }))).status, 409)
  await apply(t.prisma, after, { ref: s.s4.ref }, { today: TODAY })

  const list = await listApplicantsForHr(t.prisma, b.hrV, { ref: s.s3.ref })
  assert.equal(list.items.length, 1)
  assert.deepEqual([list.items[0].name, list.items[0].email, list.items[0].note], ['Ravi', newbie.email, 'Keen'])
  const viewed = await t.prisma.activityLog.findMany({ where: { entityId: app.id, action: 'viewed' } })
  assert.equal(viewed.length, 1)
  assert.equal(viewed[0].actorKind, 'hr')
})
