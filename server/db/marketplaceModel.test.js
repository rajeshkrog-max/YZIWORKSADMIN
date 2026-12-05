// Spec 0006, slice 1: the marketplace data model against PGlite (Postgres 19) as role yzi_app, with
// every migration applied as yzi_owner. One test per "Critical test scenarios" entry of slice 1, except
// the server run (real concurrency, AC-18), which runs once on the server. Run: npm test
//
// PGlite serves every connection from one backend, so "parallel" calls here are serialised: they prove
// the outcome (one row, one success), not the locking. The locking is proven on the server.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createTestDb, makeReady, migrationFiles } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { removePhone, setBirthDate, setVerifiedPhone, signInWithGoogle, signInWithPhone, signInWithTypedEmail } from './users.js'
import { emailProven, latestGoogleSeraSession } from './seraLink.js'
import { msg91NumberMatches } from '../../netlify/lib/seraLogin/phoneSignIn.js'
import { grantAdmin, listAdmins, revokeAdmin } from './admins.js'
import { createTag, listTags } from './tags.js'
import { grantConsent, withdrawConsent } from './consents.js'
import { addMember, createEmployer, updateEmployer } from './employers.js'
import { createOpportunity, getByRef, updateOpportunity } from './opportunities.js'
import { getPublicJob, listPublicJobs } from './publicJobs.js'
import { apply, listForOpportunity, listOwn, requestIntro, suggest } from './applications.js'
import { ensureMinimalProfile } from './profiles.js'
import { changeStatus } from './status.js'
import { listActivity } from './activity.js'
import { toHttpError } from './errors.js'
import { GUEST_VIEWER } from '../../netlify/lib/marketplace/projections.js'

const OWNER_EMAIL = 'owner@yzi.test'
const ownerEmails = new Set([OWNER_EMAIL])
const TODAY = '2026-11-29'

let t
let n = 0
const uniq = (label) => `${label}${++n}@example.test`

before(async () => {
  t = await createTestDb()
})
after(async () => {
  await t?.close()
})

// A statement that fails outside a transaction makes pglite-socket drop that connection (see testDb.js),
// so the tests run every statement meant to fail inside one, as the repositories do.
const inTx = (fn) => t.prisma.$transaction(fn)

// A fresh Google session, as feature 15 stamps it (call 21): issued now, so never before sessions_revoked_at.
const viewerOf = (userId) => resolveViewer(t.prisma, { userId, issuedAt: Date.now(), method: 'google' }, { ownerEmails })

let phones = 0
/** A fresh Indian WhatsApp number no test uses on purpose. */
const nextPhone = () => `+918${String(++phones).padStart(9, '0')}`

/** A user as feature 15 would leave them: `verified` is a Google sign in, otherwise a typed email plus WhatsApp. */
async function person(email, { verified = true, birthDate = '1995-06-15', name = 'Asha' } = {}) {
  const { user } = verified
    ? await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
    : await signInWithTypedEmail(t.prisma, { email, name, phone: nextPhone(), msg91Verified: true })
  if (birthDate) await setBirthDate(t.prisma, await viewerOf(user.id), birthDate, { today: TODAY })
  return user
}

/** The error a call rejects with, as the HTTP answer the route would send. */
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

let shared
/** Owner, admin, a Pune city tag, a Logistics industry tag (made once). */
async function base() {
  if (shared) return shared
  const owner = await person(OWNER_EMAIL)
  const ownerV = await viewerOf(owner.id)
  const adminUser = await person('admin@yzi.test')
  await grantAdmin(t.prisma, ownerV, { userId: adminUser.id })
  const adminV = await viewerOf(adminUser.id)
  const pune = await createTag(t.prisma, adminV, { kind: 'city', slug: 'pune', label: 'Pune', state: 'Maharashtra' })
  const logistics = await createTag(t.prisma, adminV, { kind: 'industry', slug: 'logistics', label: 'Logistics' })
  const skill = await createTag(t.prisma, adminV, { kind: 'skill', slug: 'packing', label: 'Packing' })
  const [fullTime] = (await listTags(t.prisma, { kind: 'engagement_type' })).filter((x) => x.slug === 'full_time')
  shared = { owner, ownerV, adminUser, adminV, pune, logistics, skill, fullTime }
  return shared
}

/** An approved employer with one member, and a `draft` opportunity (optionally opened). */
async function employerWithOpportunity({ open = true, applyBy, name = 'Acme Logistics' } = {}) {
  const b = await base()
  const memberUser = await person(uniq('employer'))
  let employer = await createEmployer(t.prisma, b.adminV, { name, cityTagId: b.pune.id, industryTagId: b.logistics.id })
  await addMember(t.prisma, b.adminV, { employerId: employer.id, userId: memberUser.id, role: 'owner' })
  employer = await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: employer.id, version: employer.version, to: 'approved' })
  let opp = await createOpportunity(t.prisma, b.adminV, {
    employerId: employer.id,
    title: `${name} warehouse packer`,
    description: `Pack parcels at the ${name} warehouse.`,
    engagementTypeTagId: b.fullTime.id,
    cityTagId: b.pune.id,
    workMode: 'on_site',
    payMinPaise: 1500000,
    payMaxPaise: 2000000,
    payUnit: 'month',
    skillTagIds: [b.skill.id],
    ...(applyBy ? { applyBy } : {}),
  })
  if (open) {
    opp = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: opp.id, version: opp.version, to: 'open' })
    // Spec 0007: a job is public only when HR switches Visible on (jobs start hidden).
    await t.prisma.opportunity.update({ where: { id: opp.id }, data: { visible: true } })
  }
  return { employer, opp, memberUser, memberV: await viewerOf(memberUser.id) }
}

/** A candidate of 18 or more with both consents. */
async function candidate(opts = {}) {
  const user = await person(uniq('candidate'), opts)
  const v = await viewerOf(user.id)
  await grantConsent(t.prisma, v, { purpose: 'profile_processing', policyVersion: '2026-11' })
  await grantConsent(t.prisma, v, { purpose: 'share_with_employers', policyVersion: '2026-11' })
  // Spec 0008: applying needs a ready profile.
  await makeReady(t.prisma, user.id)
  return { user, v: await viewerOf(user.id) }
}

const userRow = (id) => t.prisma.user.findUnique({ where: { id } })
const logFor = (entityId) => t.prisma.activityLog.findMany({ where: { entityId }, orderBy: { id: 'asc' } })

// ---------------------------------------------------------------------------------------------

test('AC-1: every migration applies as yzi_owner, every table exists, and migrations are additive', async () => {
  const { rows } = await t.pglite.query(
    `SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  )
  const tables = rows.map((r) => r.tablename)
  for (const name of [
    'activity_log', 'admin_grants', 'applications', 'candidate_profiles', 'consents', 'employer_members', 'employers',
    'files', 'guardian_consents', 'opportunities', 'opportunity_tags', 'store_check', 'tags', 'users',
  ]) {
    assert.ok(tables.includes(name), `missing table ${name}`)
  }
  assert.ok(rows.every((r) => r.tableowner === 'yzi_owner'), 'every table belongs to yzi_owner')
  // Expand only (spec 0005 rule 7, AC-1): no migration drops, renames or narrows anything.
  for (const file of await migrationFiles()) {
    const sql = (await fs.readFile(file, 'utf8')).replace(/--.*$/gm, '')
    assert.doesNotMatch(sql, /\bDROP\s+(TABLE|COLUMN|TYPE|INDEX|CONSTRAINT)\b/i, file)
    assert.doesNotMatch(sql, /\bRENAME\b/i, file)
    assert.doesNotMatch(sql, /ALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE\b/i, file)
  }
})

test('AC-2: ten engagement types after migrating, and the seed run again adds none', async () => {
  const types = await listTags(t.prisma, { kind: 'engagement_type' })
  assert.deepEqual(
    types.map((x) => [x.slug, x.label, x.sortOrder]),
    [
      ['full_time', 'Full time', 1], ['part_time', 'Part time', 2], ['internship', 'Internship', 3],
      ['freelance', 'Freelance', 4], ['temporary', 'Temporary', 5], ['contract', 'Contract', 6], ['project', 'Project', 7],
      ['task', 'Task', 8], ['shift', 'Shift', 9], ['hyperlocal', 'Hyperlocal', 10],
    ],
  )
  const [core] = (await migrationFiles()).filter((f) => f.includes('marketplace_core'))
  const seed = /INSERT INTO "tags"[\s\S]+?ON CONFLICT \("kind", "slug"\) DO NOTHING;/.exec(await fs.readFile(core, 'utf8'))[0]
  await t.pglite.exec(seed)
  assert.equal((await listTags(t.prisma, { kind: 'engagement_type' })).length, 10)
})

test('slice 1 happy path thread, with the log rows it leaves (AC-1, AC-4, AC-7, AC-12, AC-16, AC-17)', async () => {
  const b = await base()
  assert.equal(b.adminV.isAdmin, true)
  assert.equal(b.ownerV.isOwner, true)
  const { employer, opp, memberV } = await employerWithOpportunity({ name: 'Zenith Movers' })
  assert.ok(opp.ref >= 1001)
  assert.equal(opp.status, 'open')
  assert.ok(opp.publishedAt)

  const c = await candidate()
  const app = await apply(t.prisma, c.v, { opportunityId: opp.id, note: 'Can start Monday' }, { today: TODAY })
  assert.equal(app.status, 'applied')
  assert.ok(app.candidateAppliedAt)
  assert.ok(app.candidateProfileId, 'the first application made a minimal profile')

  const shortlisted = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'shortlisted' })
  const submitted = await changeStatus(t.prisma, b.adminV, {
    entity: 'application',
    id: app.id,
    version: shortlisted.version,
    to: 'submitted_to_employer',
  })
  assert.ok(submitted.submittedToEmployerAt)

  const { items } = await listForOpportunity(t.prisma, memberV, { opportunityId: opp.id, today: TODAY })
  assert.equal(items.length, 1)
  const json = JSON.stringify(items[0])
  assert.doesNotMatch(json, new RegExp(c.user.email.replace('.', '\\.')))
  assert.doesNotMatch(json, /birthDate|phone|email|resume/i)
  assert.equal(items[0].candidate.name, 'Asha')

  // The log: created, then one status row per move with its old and new value.
  const appLog = await logFor(app.id)
  assert.deepEqual(
    appLog.map((r) => [r.action, r.field, r.oldValue, r.newValue]),
    [
      ['created', null, null, null],
      ['status_changed', 'status', 'applied', 'shortlisted'],
      ['status_changed', 'status', 'shortlisted', 'submitted_to_employer'],
      ['updated', 'submitted_to_employer_at', null, submitted.submittedToEmployerAt.toISOString()],
    ],
  )
  assert.ok(appLog.every((r) => r.actorId), 'every row names who')
  const empLog = await logFor(employer.id)
  assert.ok(empLog.some((r) => r.action === 'status_changed' && r.oldValue === 'pending' && r.newValue === 'approved'))
  const { items: history } = await listActivity(t.prisma, b.adminV, { entityType: 'application', entityId: app.id })
  assert.equal(history.length, 4)
  await assert.rejects(listActivity(t.prisma, c.v, { entityId: app.id }), { status: 403 })
})

test('AC-3: uniqueness of email (any case), phone and google_sub, and no phone without the OTP check', async () => {
  const email = uniq('case')
  const { user: a } = await signInWithGoogle(t.prisma, { email, emailVerified: true, name: 'A', googleSub: `sub-${email}` })
  // The same email in another case is the same person, not a second account.
  const { user: again } = await signInWithGoogle(t.prisma, { email: email.toUpperCase(), emailVerified: true, googleSub: `sub-${email}` })
  assert.equal(again.id, a.id)
  // A different Google account for that email: refused, nothing merged.
  assert.deepEqual(await httpError(signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: 'someone-else' })), {
    status: 409,
    body: { error: 'conflict' },
  })
  // A known Google account under another email: refused.
  assert.deepEqual(await httpError(signInWithGoogle(t.prisma, { email: uniq('other'), emailVerified: true, googleSub: `sub-${email}` })), {
    status: 409,
    body: { error: 'conflict' },
  })
  // The database itself refuses a case variant (citext), whatever the code does.
  assert.equal((await httpError(inTx((tx) => tx.user.create({ data: { email: email.toUpperCase() } })))).status, 409)

  const va = await viewerOf(a.id)
  await setVerifiedPhone(t.prisma, va, { phone: '98765 43210', msg91Verified: true })
  assert.equal((await t.prisma.user.findUnique({ where: { id: a.id } })).phone, '+919876543210')
  const bPhone = nextPhone()
  const { user: b } = await signInWithTypedEmail(t.prisma, { email: uniq('phone'), phone: bPhone, msg91Verified: true })
  const vb = await viewerOf(b.id)
  assert.deepEqual(await httpError(setVerifiedPhone(t.prisma, vb, { phone: '+919876543210', msg91Verified: true })), {
    status: 409,
    body: { error: 'conflict' },
  })
  assert.deepEqual(await httpError(setVerifiedPhone(t.prisma, vb, { phone: '+919000000001', msg91Verified: false })), {
    status: 422,
    body: { error: 'phone_not_verified' },
  })
  assert.equal((await t.prisma.user.findUnique({ where: { id: b.id } })).phone, bPhone, 'a refused phone change keeps the old one')
  // The format check is in the database too.
  assert.equal((await httpError(inTx((tx) => tx.user.update({ where: { id: b.id }, data: { phone: '98765' } })))).status, 422)
  // The log names the phone change, never the number.
  const phoneRows = (await logFor(a.id)).filter((r) => r.field === 'phone')
  assert.equal(phoneRows.length, 1)
  assert.equal(phoneRows[0].oldValue, null)
  assert.equal(phoneRows[0].newValue, null)
})

test('AC-4: the age rule at the first application', async () => {
  const { opp } = await employerWithOpportunity({ name: 'Age Check Co' })
  const minor = await person(uniq('minor'), { birthDate: '2008-11-30' }) // 17 years 364 days on 29 Nov 2026
  // Spec 0007 AC-20: the first apply carries the consent tick.
  assert.deepEqual(await httpError(apply(t.prisma, await viewerOf(minor.id), { opportunityId: opp.id, consent: true }, { today: TODAY })), {
    status: 422,
    body: { error: 'age_rule' },
  })
  assert.equal(await t.prisma.candidateProfile.count({ where: { userId: minor.id } }), 0, 'nothing written')

  const eighteen = await person(uniq('eighteen'), { birthDate: '2008-11-29' })
  await makeReady(t.prisma, eighteen.id)
  assert.equal((await apply(t.prisma, await viewerOf(eighteen.id), { opportunityId: opp.id, consent: true }, { today: TODAY })).status, 'applied')

  // Legacy Sera user with no birth date: allowed only once their email is proven (call 21).
  const legacyEmail = uniq('legacy')
  await t.prisma.user.create({ data: { email: legacyEmail, name: 'Ravi', legacySeraUser: true } })
  const { user: typed } = await signInWithTypedEmail(t.prisma, { email: legacyEmail, phone: nextPhone(), msg91Verified: true })
  const noSera = async () => []
  assert.deepEqual(await httpError(ensureMinimalProfile(t.prisma, await viewerOf(typed.id), { today: TODAY, listSessions: noSera })), {
    status: 422,
    body: { error: 'age_rule' },
  })
  // The real owner's first Google sign in: confirms the phone on file, verifies the email.
  const { claimed } = await signInWithGoogle(t.prisma, {
    email: legacyEmail,
    emailVerified: true,
    googleSub: `g-${legacyEmail}`,
    phoneOnFile: { confirm: true, phone: typed.phone, msg91Verified: true },
  })
  assert.equal(claimed, true)
  assert.ok(await ensureMinimalProfile(t.prisma, await viewerOf(typed.id), { today: TODAY, listSessions: noSera }))

  const noBirth = await person(uniq('nobirth'), { birthDate: null })
  assert.deepEqual(await httpError(ensureMinimalProfile(t.prisma, await viewerOf(noBirth.id), { today: TODAY })), {
    status: 422,
    body: { error: 'age_rule' },
  })
})

test('slice 1, one account, every way in (AC-3, AC-4, AC-17, AC-20)', async () => {
  const b = await base()
  const sessionOf = (userId, method, issuedAt = Date.now()) => resolveViewer(t.prisma, { userId, issuedAt, method }, { ownerEmails })
  const refusedWritesNothing = async (userId, call, expected) => {
    const before = await userRow(userId)
    const logRows = await t.prisma.activityLog.count({ where: { entityId: userId } })
    assert.deepEqual(await httpError(call()), expected)
    const after = await userRow(userId)
    assert.deepEqual(after, before, 'a refused sign in changes nothing, not even last_sign_in_at')
    assert.equal(await t.prisma.activityLog.count({ where: { entityId: userId } }), logRows, 'and logs nothing')
  }

  // A person signs up with a typed email and WhatsApp P, then signs in with P alone and with Google:
  // all three reach the same row, with the same profile and applications.
  const email = uniq('everyway')
  const p = nextPhone()
  const typed = await signInWithTypedEmail(t.prisma, { email, name: 'Neha', phone: p, msg91Verified: true })
  assert.equal(typed.created, true)
  assert.equal(typed.user.emailVerifiedAt, null, 'a typed email never verifies the email')
  await setBirthDate(t.prisma, await sessionOf(typed.user.id, 'phone'), '1998-02-10', { today: TODAY })
  const { opp } = await employerWithOpportunity({ name: 'Every Way Co' })
  await makeReady(t.prisma, typed.user.id)
  const app = await apply(t.prisma, await sessionOf(typed.user.id, 'phone'), { opportunityId: opp.id, consent: true }, { today: TODAY })

  const byPhone = await signInWithPhone(t.prisma, { phone: p, msg91Verified: msg91NumberMatches(`91${p.slice(3)}`, p.slice(3)) })
  assert.equal(byPhone.user.id, typed.user.id)
  assert.equal(byPhone.created, false)
  const oldPhoneSession = { userId: typed.user.id, issuedAt: Date.now() - 1000, method: 'phone' }

  // Google on that unverified row with a phone: confirm or remove first, and nothing is written until then.
  const google = { email, emailVerified: true, googleSub: `g-${email}`, name: 'Neha G' }
  await refusedWritesNothing(typed.user.id, () => signInWithGoogle(t.prisma, google), {
    status: 409,
    body: { error: 'confirm_phone', phoneHint: `…${p.slice(-4)}` },
  })
  // Confirming a different number is refused.
  await refusedWritesNothing(
    typed.user.id,
    () => signInWithGoogle(t.prisma, { ...google, phoneOnFile: { confirm: true, phone: nextPhone(), msg91Verified: true } }),
    { status: 422, body: { error: 'invalid', field: 'phone' } },
  )
  const claim = await signInWithGoogle(t.prisma, { ...google, phoneOnFile: { confirm: true, phone: p, msg91Verified: true } })
  assert.equal(claim.user.id, typed.user.id)
  assert.equal(claim.claimed, true)
  assert.equal(claim.user.phone, p, 'a confirmed phone stays')
  assert.ok(claim.user.emailVerifiedAt)
  assert.equal(claim.user.name, 'Neha', 'sign in never overwrites a name')
  assert.equal(claim.revokedAt, claim.user.sessionsRevokedAt.getTime())
  // The claim signs out older sessions; the session it issues (stamped with revokedAt) is the user.
  assert.equal(await resolveViewer(t.prisma, oldPhoneSession, { ownerEmails }), GUEST_VIEWER)
  const claimSession = await sessionOf(typed.user.id, 'google', claim.revokedAt)
  assert.equal(claimSession.userId, typed.user.id)
  assert.equal(await sessionOf(typed.user.id, 'google', claim.revokedAt - 1), GUEST_VIEWER, 'strictly earlier is a guest')

  // Afterwards every way in reaches the same account, with the same profile and applications.
  const again = await signInWithGoogle(t.prisma, google)
  assert.equal(again.user.id, typed.user.id)
  assert.equal(again.claimed, false)
  const viaTyped = await signInWithTypedEmail(t.prisma, { email, phone: p, msg91Verified: true })
  assert.equal(viaTyped.user.id, typed.user.id)
  for (const method of ['google', 'phone']) {
    const v = await sessionOf(typed.user.id, method)
    assert.equal(v.candidateProfileId, app.candidateProfileId, method)
    assert.deepEqual((await listOwn(t.prisma, v, {})).items.map((a) => a.id), [app.id], method)
  }

  // Refusals on that Google verified account.
  await refusedWritesNothing(typed.user.id, () => signInWithTypedEmail(t.prisma, { email, phone: nextPhone(), msg91Verified: true }), {
    status: 409,
    body: { error: 'phone_mismatch' },
  })
  await refusedWritesNothing(typed.user.id, () => signInWithGoogle(t.prisma, { ...google, googleSub: 'another-google-account' }), {
    status: 409,
    body: { error: 'conflict' },
  })
  await refusedWritesNothing(typed.user.id, () => signInWithGoogle(t.prisma, { ...google, emailVerified: false }), {
    status: 422,
    body: { error: 'email_not_verified' },
  })
  // An OTP whose verified number differs from the number sent counts as not verified.
  const otherNumber = msg91NumberMatches('919111111111', p.slice(3))
  assert.equal(otherNumber, false)
  await refusedWritesNothing(typed.user.id, () => signInWithPhone(t.prisma, { phone: p, msg91Verified: otherNumber }), {
    status: 422,
    body: { error: 'phone_not_verified' },
  })
  await refusedWritesNothing(typed.user.id, () => signInWithTypedEmail(t.prisma, { email, phone: p, msg91Verified: false }), {
    status: 422,
    body: { error: 'phone_not_verified' },
  })

  // A typed email on a Google verified account with no phone: sign in with Google instead, nothing stored.
  const gOnly = await person(uniq('googleonly'))
  await refusedWritesNothing(gOnly.id, () => signInWithTypedEmail(t.prisma, { email: gOnly.email, phone: nextPhone(), msg91Verified: true }), {
    status: 409,
    body: { error: 'google_sign_in_required' },
  })
  // A phone held by another account.
  await refusedWritesNothing(typed.user.id, () => signInWithTypedEmail(t.prisma, { email: uniq('stranger'), phone: p, msg91Verified: true }), {
    status: 409,
    body: { error: 'conflict' },
  })
  assert.equal(await t.prisma.user.count({ where: { phone: p } }), 1)
  // An unknown number.
  assert.deepEqual(await httpError(signInWithPhone(t.prisma, { phone: nextPhone(), msg91Verified: true })), {
    status: 404,
    body: { error: 'no_account' },
  })

  // A legacy row (no phone) binds the typed sign in's number. Its real owner's first Google sign in then
  // removes that number and signs the stranger out at once.
  const legacyEmail = uniq('legacybind')
  const legacy = await t.prisma.user.create({ data: { email: legacyEmail, name: 'Old Sera', legacySeraUser: true } })
  const strangerPhone = nextPhone()
  const bound = await signInWithTypedEmail(t.prisma, { email: legacyEmail, name: 'Stranger', phone: strangerPhone, msg91Verified: true })
  assert.equal(bound.user.id, legacy.id)
  assert.equal(bound.user.phone, strangerPhone)
  assert.equal(bound.user.name, 'Old Sera')
  const strangerSession = { userId: legacy.id, issuedAt: Date.now() - 1000, method: 'phone' }
  assert.equal((await resolveViewer(t.prisma, strangerSession, { ownerEmails })).userId, legacy.id)
  const removed = await signInWithGoogle(t.prisma, { email: legacyEmail, emailVerified: true, googleSub: `g-${legacyEmail}`, phoneOnFile: { remove: true } })
  assert.equal(removed.claimed, true)
  assert.equal(removed.user.phone, null)
  assert.equal(await resolveViewer(t.prisma, strangerSession, { ownerEmails }), GUEST_VIEWER)
  assert.equal((await sessionOf(legacy.id, 'google', removed.revokedAt)).userId, legacy.id)
  assert.deepEqual(await httpError(signInWithPhone(t.prisma, { phone: strangerPhone, msg91Verified: true })), {
    status: 404,
    body: { error: 'no_account' },
  })
  const phoneLog = (await logFor(legacy.id)).filter((r) => r.field === 'phone')
  assert.ok(phoneLog.length >= 2 && phoneLog.every((r) => r.oldValue == null && r.newValue == null), 'the number is never logged')

  // removePhone, signed in: clears the phone and signs out older sessions.
  const rp = await person(uniq('removephone'), { verified: false })
  const rpOld = { userId: rp.id, issuedAt: Date.now() - 1000, method: 'phone' }
  const afterRemove = await removePhone(t.prisma, await sessionOf(rp.id, 'phone'))
  assert.equal(afterRemove.phone, null)
  assert.ok(afterRemove.sessionsRevokedAt)
  assert.equal(await resolveViewer(t.prisma, rpOld, { ownerEmails }), GUEST_VIEWER)
  assert.equal((await sessionOf(rp.id, 'phone', afterRemove.sessionsRevokedAt.getTime())).userId, rp.id)
  assert.deepEqual(await httpError(removePhone(t.prisma, GUEST_VIEWER)), { status: 403, body: { error: 'forbidden' } })

  // A verified owner signed in by WhatsApp is an admin, not an owner; on a Google session an owner again.
  const ownerPhone = nextPhone()
  await setVerifiedPhone(t.prisma, b.ownerV, { phone: ownerPhone, msg91Verified: true })
  const ownerByPhone = await signInWithPhone(t.prisma, { phone: ownerPhone, msg91Verified: true })
  assert.equal(ownerByPhone.user.id, b.owner.id)
  const ownerPhoneV = await sessionOf(b.owner.id, 'phone')
  assert.equal(ownerPhoneV.isOwner, false)
  assert.equal(ownerPhoneV.isAdmin, true)
  assert.equal(ownerPhoneV.primaryKind, 'admin')
  const helper = await person(uniq('helper'))
  assert.deepEqual(await httpError(grantAdmin(t.prisma, ownerPhoneV, { userId: helper.id })), { status: 403, body: { error: 'forbidden' } })
  const ownerGoogleV = await sessionOf(b.owner.id, 'google')
  assert.equal(ownerGoogleV.isOwner, true)
  assert.ok(await grantAdmin(t.prisma, ownerGoogleV, { userId: helper.id }))

  // A person with an erasure request can still sign in, and the request stays.
  const erasing = await person(uniq('erasing'), { verified: false })
  const requestedAt = new Date('2026-11-28T10:00:00Z')
  await t.prisma.user.update({ where: { id: erasing.id }, data: { erasureRequestedAt: requestedAt } })
  const erasingIn = await signInWithPhone(t.prisma, { phone: erasing.phone, msg91Verified: true })
  assert.equal(erasingIn.user.erasureRequestedAt.getTime(), requestedAt.getTime())
})

test('call 21: a legacy typed user is proven only by a Sera session signed in with Google', async () => {
  const { opp } = await employerWithOpportunity({ name: 'Legacy Proof Co' })
  const legacyEmail = uniq('legacysera')
  await t.prisma.user.create({ data: { email: legacyEmail, name: 'Ravi', legacySeraUser: true } })
  const phone = nextPhone()
  const { user } = await signInWithTypedEmail(t.prisma, { email: legacyEmail, phone, msg91Verified: true })
  const v = await viewerOf(user.id)
  const report = { overall: 70 }
  const typedSera = { sessionId: 's-typed', email: legacyEmail.toUpperCase(), phone: phone.slice(3), emailVerified: false, report }
  const googleSera = { sessionId: 's-google', email: ` ${legacyEmail} `, emailVerified: true, report }

  // Only typed Sera sessions, even with the same phone: no exemption, no report link.
  const typedOnly = async () => [typedSera]
  assert.equal(await emailProven(user, { listSessions: typedOnly }), false)
  assert.equal(await latestGoogleSeraSession(legacyEmail, { listSessions: typedOnly, getReservation: async () => null }), null)
  // Spec 0008 AC-13: not proven, so the profile still needs a birth date before applying.
  await makeReady(t.prisma, user.id)
  assert.deepEqual(await httpError(apply(t.prisma, v, { opportunityId: opp.id }, { today: TODAY, listSessions: typedOnly })), {
    status: 422,
    body: { error: 'profile_required', missing: ['birth_date'] },
  })
  // A Sera read error is "not proven", never a crash.
  const broken = async () => {
    throw Object.assign(new Error('disk'), { code: 'EIO' })
  }
  assert.equal(await emailProven(user, { listSessions: broken }), false)

  // A Google signed Sera session after a typed one: the first matching file is not what decides.
  const both = async () => [typedSera, googleSera]
  assert.equal(await emailProven(user, { listSessions: both }), true)
  assert.equal((await latestGoogleSeraSession(legacyEmail, { listSessions: both, getReservation: async () => null })).sessionId, 's-google')
  const applied = await apply(t.prisma, v, { opportunityId: opp.id, name: 'Lata', consent: true }, { today: TODAY, listSessions: both })
  assert.equal(applied.status, 'applied')
  assert.equal((await userRow(user.id)).emailVerifiedAt, null, 'Sera proof never sets email_verified_at')

  // Several Google sessions with a report: the reservation names the one; with no match, none is picked.
  const second = { ...googleSera, sessionId: 's-google-2' }
  const many = async () => [googleSera, second, typedSera]
  assert.equal((await latestGoogleSeraSession(legacyEmail, { listSessions: many, getReservation: async () => ({ sessionId: 's-google-2' }) })).sessionId, 's-google-2')
  assert.equal(await latestGoogleSeraSession(legacyEmail, { listSessions: many, getReservation: async () => ({ sessionId: 'other' }) }), null)
  // A Google session without a report is proof, but no report to link.
  const noReport = async () => [{ ...googleSera, report: null }]
  assert.equal(await emailProven(user, { listSessions: noReport }), true)
  assert.equal(await latestGoogleSeraSession(legacyEmail, { listSessions: noReport }), null)
})

test('AC-5: one application per pair, hidden rows become the candidate application, closed refuses', async () => {
  const b = await base()
  const { opp } = await employerWithOpportunity({ name: 'Pair Rules Ltd' })
  const c = await candidate()
  const first = await apply(t.prisma, c.v, { opportunityId: opp.id }, { today: TODAY })
  const second = await httpError(apply(t.prisma, await viewerOf(c.user.id), { opportunityId: opp.id }, { today: TODAY }))
  assert.deepEqual(second, { status: 409, body: { error: 'conflict', applicationId: first.id } })

  // Hidden admin suggestion: applying turns it into theirs, still shortlisted, no error.
  const c2 = await candidate()
  const profile2 = await ensureMinimalProfile(t.prisma, c2.v, { today: TODAY })
  const suggested = await suggest(t.prisma, b.adminV, { opportunityId: opp.id, candidateProfileId: profile2.id, matchReason: 'good fit' })
  const viaApply = await apply(t.prisma, await viewerOf(c2.user.id), { opportunityId: opp.id }, { today: TODAY })
  assert.equal(viaApply.id, suggested.id)
  assert.equal(viaApply.status, 'shortlisted')
  assert.ok(viaApply.candidateAppliedAt)

  // Hidden rejected row: reopens as applied, logged as a system move on the candidate's behalf.
  const c3 = await candidate()
  const profile3 = await ensureMinimalProfile(t.prisma, c3.v, { today: TODAY })
  const s3 = await suggest(t.prisma, b.adminV, { opportunityId: opp.id, candidateProfileId: profile3.id })
  await changeStatus(t.prisma, b.adminV, { entity: 'application', id: s3.id, version: s3.version, to: 'rejected' })
  const reopened = await apply(t.prisma, await viewerOf(c3.user.id), { opportunityId: opp.id }, { today: TODAY })
  assert.equal(reopened.id, s3.id)
  assert.equal(reopened.status, 'applied')
  const reopenRow = (await logFor(s3.id)).find((r) => r.action === 'status_changed' && r.newValue === 'applied')
  assert.equal(reopenRow.actorKind, 'system')
  assert.equal(reopenRow.actorId, c3.user.id)

  // Their own withdrawn row: not_eligible, no id.
  const c4 = await candidate()
  const own = await apply(t.prisma, c4.v, { opportunityId: opp.id }, { today: TODAY })
  const v4 = await viewerOf(c4.user.id)
  await changeStatus(t.prisma, v4, { entity: 'application', id: own.id, version: own.version, to: 'withdrawn' })
  assert.deepEqual(await httpError(apply(t.prisma, v4, { opportunityId: opp.id }, { today: TODAY })), {
    status: 409,
    body: { error: 'not_eligible' },
  })

  // After apply_by, India time.
  const { opp: dated } = await employerWithOpportunity({ name: 'Deadline Pvt', applyBy: '2026-11-28' })
  // Spec 0007 AC-19: an expired job answers 403 not_open (spec 0006 said 422).
  assert.deepEqual(await httpError(apply(t.prisma, (await candidate()).v, { opportunityId: dated.id }, { today: TODAY })), {
    status: 403,
    body: { error: 'not_open' },
  })
  // Not public at all (a draft): spec 0007 AC-19 answers 404, as if it did not exist.
  const { opp: draft } = await employerWithOpportunity({ name: 'Drafty Co', open: false })
  assert.deepEqual(await httpError(apply(t.prisma, (await candidate()).v, { opportunityId: draft.id }, { today: TODAY })), {
    status: 404,
    body: { error: 'not_found' },
  })
})

test('AC-5: twenty applies at once leave one row; the rest answer 409 with its id', async () => {
  const { opp } = await employerWithOpportunity({ name: 'Rush Hour Co' })
  const c = await candidate()
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => apply(t.prisma, c.v, { opportunityId: opp.id }, { today: TODAY })))
  const ok = results.filter((r) => r.status === 'fulfilled')
  assert.equal(ok.length, 1)
  for (const r of results.filter((x) => x.status === 'rejected')) {
    assert.deepEqual(toHttpError(r.reason), { status: 409, body: { error: 'conflict', applicationId: ok[0].value.id } })
  }
  assert.equal(await t.prisma.application.count({ where: { opportunityId: opp.id } }), 1)
})

test('AC-9: transitions, reasons, overrides and the approved employer rule', async () => {
  const b = await base()
  const { employer, opp } = await employerWithOpportunity({ name: 'Mover Moves', open: false })
  let o = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: opp.id, version: opp.version, to: 'closed' })
  // closed is final
  assert.deepEqual(
    await httpError(changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: o.id, version: o.version, to: 'open' })),
    { status: 422, body: { error: 'invalid_transition' } },
  )
  assert.deepEqual(
    await httpError(changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: o.id, version: o.version, to: 'draft', override: true })),
    { status: 422, body: { error: 'reason_required' } },
  )
  o = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: o.id, version: o.version, to: 'draft', override: true, reason: 'closed by mistake' })
  assert.equal(o.status, 'draft')
  const forced = (await logFor(o.id)).find((r) => r.action === 'status_overridden')
  assert.equal(forced.reason, 'closed by mistake')

  // Override to open under a suspended employer: still refused.
  const e = await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: employer.id, version: employer.version, to: 'suspended', reason: 'audit' })
  assert.equal(e.approvalStatus, 'suspended')
  assert.deepEqual(
    await httpError(changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: o.id, version: o.version, to: 'open', override: true, reason: 'x' })),
    { status: 422, body: { error: 'invalid_transition' } },
  )

  // interviewing needs interview_at
  const { opp: opp2 } = await employerWithOpportunity({ name: 'Interview Inc' })
  const c = await candidate()
  let app = await apply(t.prisma, c.v, { opportunityId: opp2.id }, { today: TODAY })
  app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'shortlisted' })
  app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'submitted_to_employer' })
  assert.deepEqual(
    await httpError(changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'interviewing' })),
    { status: 422, body: { error: 'invalid', field: 'interview_at' } },
  )
  app = await changeStatus(t.prisma, b.adminV, {
    entity: 'application',
    id: app.id,
    version: app.version,
    to: 'interviewing',
    input: { interviewAt: '2026-12-02T05:30:00.000Z' },
  })
  assert.equal(app.interviewAt.toISOString(), '2026-12-02T05:30:00.000Z')
  // A candidate cannot move their own application forward, and cannot see someone else's.
  assert.deepEqual(
    await httpError(changeStatus(t.prisma, await viewerOf(c.user.id), { entity: 'application', id: app.id, version: app.version, to: 'selected' })),
    { status: 422, body: { error: 'invalid_transition' } },
  )
  const stranger = await candidate()
  assert.deepEqual(
    await httpError(changeStatus(t.prisma, stranger.v, { entity: 'application', id: app.id, version: app.version, to: 'withdrawn' })),
    { status: 404, body: { error: 'not_found' } },
  )
})

test('AC-10 and AC-11: stale versions, and the suspension cascade', async () => {
  const b = await base()
  const { employer, opp, memberV } = await employerWithOpportunity({ name: 'Cascade Corp' })
  // Two editors load version N; the second save is stale and changes nothing.
  const loaded = await t.prisma.opportunity.findUnique({ where: { id: opp.id } })
  await updateOpportunity(t.prisma, b.adminV, { id: opp.id, version: loaded.version, data: { perks: 'Lunch' } }, { today: TODAY })
  assert.deepEqual(
    await httpError(updateOpportunity(t.prisma, b.adminV, { id: opp.id, version: loaded.version, data: { perks: 'Bus' } }, { today: TODAY })),
    { status: 409, body: { error: 'stale_version' } },
  )
  const fresh = await t.prisma.opportunity.findUnique({ where: { id: opp.id } })
  assert.equal(fresh.perks, 'Lunch')
  assert.equal(fresh.version, loaded.version + 1)

  // Two open, one draft: suspending pauses the two, bumps and logs them, leaves the draft.
  const second = await createOpportunity(t.prisma, b.adminV, {
    employerId: employer.id,
    title: 'Driver',
    description: 'Drive',
    engagementTypeTagId: b.fullTime.id,
    workMode: 'remote',
  })
  const secondOpen = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: second.id, version: second.version, to: 'open' })
  const draft = await createOpportunity(t.prisma, b.adminV, {
    employerId: employer.id,
    title: 'Helper',
    description: 'Help',
    engagementTypeTagId: b.fullTime.id,
    workMode: 'remote',
  })
  const emp = await t.prisma.employer.findUnique({ where: { id: employer.id } })
  await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: emp.id, version: emp.version, to: 'suspended', reason: 'documents expired' })

  const after1 = await t.prisma.opportunity.findUnique({ where: { id: opp.id } })
  const after2 = await t.prisma.opportunity.findUnique({ where: { id: second.id } })
  const after3 = await t.prisma.opportunity.findUnique({ where: { id: draft.id } })
  assert.equal(after1.status, 'paused')
  assert.equal(after1.statusReason, 'employer_suspended')
  assert.equal(after1.version, fresh.version + 1)
  assert.equal(after2.status, 'paused')
  assert.equal(after2.version, secondOpen.version + 1)
  assert.equal(after3.status, 'draft')
  assert.equal(after3.version, draft.version)
  const cascadeRow = (await logFor(opp.id)).find((r) => r.reason === 'employer_suspended')
  assert.equal(cascadeRow.actorKind, 'system')

  // The suspended employer's member now sees only its own employer record.
  const member = await viewerOf(memberV.userId)
  assert.deepEqual(member.approvedEmployerIds, [])
  // Spec 0007 AC-15: a paused job that is still visible stays on the board as expired, for everyone signed in.
  const pausedView = await getByRef(t.prisma, member, after1.ref, { today: TODAY })
  assert.deepEqual([pausedView.expired, pausedView.canApply, 'status' in pausedView], [true, false, false])

  // Approving again reopens nothing.
  const emp2 = await t.prisma.employer.findUnique({ where: { id: employer.id } })
  await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: emp2.id, version: emp2.version, to: 'approved' })
  assert.equal((await t.prisma.opportunity.findUnique({ where: { id: opp.id } })).status, 'paused')
})

test('AC-7: if the log write fails, the change rolls back', async () => {
  const b = await base()
  const { opp } = await employerWithOpportunity({ name: 'Rollback Ltd', open: false })
  await t.asSuperuser((db) => db.exec('REVOKE INSERT ON TABLE activity_log FROM yzi_app'))
  try {
    const err = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: opp.id, version: opp.version, to: 'open' }).catch((e) => e)
    assert.ok(err instanceof Error)
  } finally {
    await t.asSuperuser((db) => db.exec('GRANT INSERT ON TABLE activity_log TO yzi_app'))
  }
  const row = await t.prisma.opportunity.findUnique({ where: { id: opp.id } })
  assert.equal(row.status, 'draft')
  assert.equal(row.version, opp.version)
})

test('AC-8: as yzi_app, the activity log cannot be updated, deleted or truncated', async () => {
  const { rows } = await t.pglite.query('SELECT current_user AS u')
  assert.equal(rows[0].u, 'yzi_app')
  assert.ok((await t.prisma.activityLog.count()) > 0)
  for (const attempt of [
    (tx) => tx.$executeRaw`UPDATE activity_log SET action = action`,
    (tx) => tx.$executeRaw`DELETE FROM activity_log`,
    (tx) => tx.$executeRaw`TRUNCATE activity_log`,
    (tx) => tx.activityLog.updateMany({ data: { reason: 'x' } }),
    (tx) => tx.activityLog.deleteMany({}),
  ]) {
    const err = await inTx(attempt).then(() => null, (e) => e)
    assert.ok(err, 'must fail')
    assert.match(JSON.stringify({ m: err.message, c: err.cause?.originalCode, d: err.meta }), /42501|permission denied/)
  }
  // Insert and select still work (every other test depends on it).
  assert.ok(await t.prisma.activityLog.findFirst())
})

test('AC-12, AC-13, AC-17: what leaks and what does not, at the database level', async () => {
  const b = await base()
  const { employer, opp, memberV } = await employerWithOpportunity({ name: 'Secret Foods' })
  // Guest (spec 0007 AC-16): the view public_jobs; a masked job has no name (also not in the title or
  // slug), no website, no employer_id. Jobs are masked by default.
  const guestView = await getPublicJob(t.prisma, opp.ref, { today: TODAY })
  const guestJson = JSON.stringify(guestView)
  assert.doesNotMatch(guestJson, /secret/i)
  assert.doesNotMatch(guestJson, new RegExp(employer.id))
  assert.equal(guestView.company, '********')
  const pub = await listPublicJobs(t.prisma, { today: TODAY })
  assert.doesNotMatch(JSON.stringify(pub), /secret/i)

  // Withdrawing share_with_employers takes the candidate out of the employer's list.
  const c = await candidate()
  let app = await apply(t.prisma, c.v, { opportunityId: opp.id }, { today: TODAY })
  app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'shortlisted' })
  app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'submitted_to_employer' })
  assert.equal((await listForOpportunity(t.prisma, memberV, { opportunityId: opp.id, today: TODAY })).items.length, 1)
  await withdrawConsent(t.prisma, c.v, { purpose: 'share_with_employers' })
  assert.equal((await listForOpportunity(t.prisma, memberV, { opportunityId: opp.id, today: TODAY })).items.length, 0)
  // AC-13: one active consent per purpose; granting again adds a row, the trail stays.
  assert.deepEqual(await httpError(grantConsent(t.prisma, c.v, { purpose: 'profile_processing', policyVersion: '2026-11' })), {
    status: 409,
    body: { error: 'conflict' },
  })
  await grantConsent(t.prisma, c.v, { purpose: 'share_with_employers', policyVersion: '2026-12' })
  assert.equal(await t.prisma.consent.count({ where: { userId: c.user.id, purpose: 'share_with_employers' } }), 2)

  // An admin suggestion at shortlisted is absent from the candidate's list; rejected there, it never
  // reaches the employer.
  const c2 = await candidate()
  const p2 = await ensureMinimalProfile(t.prisma, c2.v, { today: TODAY })
  const s = await suggest(t.prisma, b.adminV, { opportunityId: opp.id, candidateProfileId: p2.id })
  const v2 = await viewerOf(c2.user.id)
  assert.equal((await listOwn(t.prisma, v2, { today: TODAY })).items.length, 0)
  await changeStatus(t.prisma, b.adminV, { entity: 'application', id: s.id, version: s.version, to: 'rejected' })
  const employerList = await listForOpportunity(t.prisma, memberV, { opportunityId: opp.id, today: TODAY })
  assert.ok(!employerList.items.some((x) => x.id === s.id))
  assert.equal((await listOwn(t.prisma, await viewerOf(c.user.id), { today: TODAY })).items.length, 1)

  // Another employer cannot list this opportunity's applications.
  const { memberV: otherMember } = await employerWithOpportunity({ name: 'Other Co' })
  assert.deepEqual(await httpError(listForOpportunity(t.prisma, otherMember, { opportunityId: opp.id })), { status: 404, body: { error: 'not_found' } })

  // An employer intro needs a candidate it may browse, against its own opportunity.
  assert.deepEqual(await httpError(requestIntro(t.prisma, otherMember, { opportunityId: opp.id, candidateProfileId: p2.id })), {
    status: 404,
    body: { error: 'not_found' },
  })

  // AC-17: a typed email user with a grant is never an admin.
  const typed = await person(uniq('typed'), { verified: false, birthDate: null })
  await grantAdmin(t.prisma, b.ownerV, { userId: typed.id })
  const typedV = await viewerOf(typed.id)
  assert.equal(typedV.isAdmin, false)
  // The open opportunity is public, so they can see it, but they cannot move it.
  const current = await t.prisma.opportunity.findUnique({ where: { id: opp.id } })
  assert.deepEqual(await httpError(changeStatus(t.prisma, typedV, { entity: 'opportunity', id: opp.id, version: current.version, to: 'closed' })), {
    status: 422,
    body: { error: 'invalid_transition' },
  })
  // Even the owner email typed without Google is not an owner.
  const ownerTyped = await resolveViewer(t.prisma, { userId: typed.id, issuedAt: Date.now(), method: 'phone' }, { ownerEmails: new Set([typed.email]) })
  assert.equal(ownerTyped.isOwner, false)
})

test('AC-17: only owners grant and revoke, owners cannot be revoked, one active grant, every change logged', async () => {
  const b = await base()
  const u = await person(uniq('helper'))
  assert.deepEqual(await httpError(grantAdmin(t.prisma, b.adminV, { userId: u.id })), { status: 403, body: { error: 'forbidden' } })
  const grant = await grantAdmin(t.prisma, b.ownerV, { userId: u.id })
  assert.deepEqual(await httpError(grantAdmin(t.prisma, b.ownerV, { userId: u.id })), { status: 409, body: { error: 'conflict' } })
  assert.equal((await viewerOf(u.id)).isAdmin, true)
  assert.ok((await listAdmins(t.prisma, b.ownerV)).some((g) => g.userId === u.id))
  await revokeAdmin(t.prisma, b.ownerV, { userId: u.id }, { ownerEmails })
  assert.equal((await viewerOf(u.id)).isAdmin, false)
  assert.deepEqual(
    (await logFor(grant.id)).map((r) => r.action),
    ['granted', 'revoked'],
  )
  assert.deepEqual(await httpError(revokeAdmin(t.prisma, b.ownerV, { userId: b.owner.id }, { ownerEmails })), {
    status: 409,
    body: { error: 'owner_cannot_be_revoked' },
  })
})

test('AC-16: refs start at 1001 and never change; a new title gives a new slug', async () => {
  const b = await base()
  const { opp } = await employerWithOpportunity({ name: 'Slug Works', open: false })
  const refs = (await t.prisma.opportunity.findMany({ select: { ref: true } })).map((r) => r.ref)
  assert.ok(Math.min(...refs) >= 1001)
  assert.equal(new Set(refs).size, refs.length)
  const updated = await updateOpportunity(t.prisma, b.adminV, { id: opp.id, version: opp.version, data: { title: 'Night shift loader' } }, { today: TODAY })
  assert.equal(updated.ref, opp.ref)
  assert.equal(updated.slug, 'night-shift-loader-pune')
  assert.notEqual(updated.slug, opp.slug)
})

test('checks in the database answer 422, and wrong or inactive tags are refused', async () => {
  const b = await base()
  const { employer } = await employerWithOpportunity({ name: 'Checks Co', open: false })
  const baseOpp = { employerId: employer.id, title: 'T', description: 'D', engagementTypeTagId: b.fullTime.id, workMode: 'on_site', cityTagId: b.pune.id }
  // pay_max below pay_min, a pay with no unit, on site with no city: the database refuses each.
  for (const bad of [
    { payMinPaise: 500, payMaxPaise: 100, payUnit: 'month' },
    { payMinPaise: 500 },
    { cityTagId: null },
  ]) {
    assert.deepEqual(await httpError(createOpportunity(t.prisma, b.adminV, { ...baseOpp, ...bad })), { status: 422, body: { error: 'invalid' } })
  }
  // A float of paise is refused before it reaches the database.
  assert.deepEqual(await httpError(createOpportunity(t.prisma, b.adminV, { ...baseOpp, payMinPaise: 10.5, payUnit: 'month' })), {
    status: 422,
    body: { error: 'invalid', field: 'payMinPaise' },
  })
  // A city tag where an engagement type belongs.
  assert.deepEqual(await httpError(createOpportunity(t.prisma, b.adminV, { ...baseOpp, engagementTypeTagId: b.pune.id })), {
    status: 422,
    body: { error: 'invalid', field: 'engagement_type_tag_id' },
  })
  // GSTIN shape, upper cased by the repository first.
  const e = await createEmployer(t.prisma, b.adminV, { name: 'Gst Co', gstin: ' 27aaaaa0000a1z5 ' })
  assert.equal(e.gstin, '27AAAAA0000A1Z5')
  assert.equal((await httpError(createEmployer(t.prisma, b.adminV, { name: 'Bad Gst', gstin: 'NOT-A-GSTIN' }))).status, 422)
  assert.equal((await httpError(createEmployer(t.prisma, b.adminV, { name: 'Dup Gst', gstin: '27AAAAA0000A1Z5' }))).status, 409)
  // An employer member cannot change the masking.
  const { employer: own, memberV } = await employerWithOpportunity({ name: 'Mask Co', open: false })
  const masked = await updateEmployer(t.prisma, memberV, { id: own.id, version: own.version, data: { showName: true, website: 'https://mask.example' } })
  assert.equal(masked.showName, false)
  assert.equal(masked.website, 'https://mask.example')
})
