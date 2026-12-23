// Spec 0006, slice 1: repository rules and security cases beyond the critical scenarios in
// marketplaceModel.test.js. PGlite (Postgres 19) as role yzi_app, every migration applied as yzi_owner.
// Each test names the acceptance criterion it covers. Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb, makeReady } from './testDb.js'
import { parseOwnerEmails, resolveViewer } from './viewer.js'
import { normaliseEmail, normaliseIndianPhone, setBirthDate, setVerifiedPhone, signInWithGoogle, signInWithTypedEmail } from './users.js'
import { grantAdmin, listAdmins, revokeAdmin } from './admins.js'
import { createTag, listTags, setTagActive } from './tags.js'
import { grantConsent, listOwnConsents, withdrawConsent } from './consents.js'
import { addMember, createEmployer, listEmployers, updateEmployer } from './employers.js'
import { createOpportunity, getByRef, listForAdmin, listForEmployer, updateOpportunity } from './opportunities.js'
import { listPublicJobs } from './publicJobs.js'
import { apply, getApplication, requestIntro, suggest } from './applications.js'
import { ensureMinimalProfile, getProfile } from './profiles.js'
import { changeStatus } from './status.js'
import { toHttpError } from './errors.js'
import { GUEST_VIEWER } from '../../netlify/lib/marketplace/projections.js'

const TODAY = '2026-11-29'
const OWNER_EMAIL = 'owner@repos.test'
const ownerEmails = new Set([OWNER_EMAIL])

let t
let n = 0
const uniq = (label) => `${label}${++n}@repos.test`
before(async () => {
  t = await createTestDb()
})
after(async () => {
  await t?.close()
})

// A fresh Google session, as feature 15 stamps it (call 21).
const viewerOf = (userId) => resolveViewer(t.prisma, { userId, issuedAt: Date.now(), method: 'google' }, { ownerEmails })

let phones = 0
/** A fresh Indian WhatsApp number no test uses on purpose. */
const nextPhone = () => `+917${String(++phones).padStart(9, '0')}`
// A statement meant to fail runs inside a transaction (pglite-socket drops the connection otherwise).
const inTx = (fn) => t.prisma.$transaction(fn)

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

/** `verified` is a Google sign in, otherwise a typed email plus WhatsApp. */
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
  const adminUser = await person(uniq('admin'))
  await grantAdmin(t.prisma, ownerV, { userId: adminUser.id })
  const adminV = await viewerOf(adminUser.id)
  const pune = await createTag(t.prisma, adminV, { kind: 'city', slug: 'pune', label: 'Pune' })
  const nagpur = await createTag(t.prisma, adminV, { kind: 'city', slug: 'nagpur', label: 'Nagpur' })
  const retail = await createTag(t.prisma, adminV, { kind: 'industry', slug: 'retail', label: 'Retail' })
  const skill = await createTag(t.prisma, adminV, { kind: 'skill', slug: 'billing', label: 'Billing' })
  const [fullTime] = (await listTags(t.prisma, { kind: 'engagement_type' })).filter((x) => x.slug === 'full_time')
  shared = { owner, ownerV, adminUser, adminV, pune, nagpur, retail, skill, fullTime }
  return shared
}

const oppInput = (b, employerId, extra = {}) => ({
  employerId,
  title: 'Store billing assistant',
  description: 'Billing at the counter',
  engagementTypeTagId: b.fullTime.id,
  cityTagId: b.pune.id,
  workMode: 'on_site',
  ...extra,
})

async function approvedEmployerWithMember(name = 'Shop Co', role = 'owner') {
  const b = await base()
  const memberUser = await person(uniq('member'))
  let employer = await createEmployer(t.prisma, b.adminV, { name, cityTagId: b.pune.id, industryTagId: b.retail.id })
  await addMember(t.prisma, b.adminV, { employerId: employer.id, userId: memberUser.id, role })
  employer = await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: employer.id, version: employer.version, to: 'approved' })
  return { employer, memberUser, memberV: await viewerOf(memberUser.id) }
}

async function openOpportunity(employerId, extra) {
  const b = await base()
  const d = await createOpportunity(t.prisma, b.adminV, oppInput(b, employerId, extra))
  const o = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: d.id, version: d.version, to: 'open' })
  // Spec 0007: a job is public only when HR switches Visible on (jobs start hidden).
  await t.prisma.opportunity.update({ where: { id: o.id }, data: { visible: true } })
  return o
}

async function candidate({ share = true, ...opts } = {}) {
  const user = await person(uniq('cand'), opts)
  const v = await viewerOf(user.id)
  await grantConsent(t.prisma, v, { purpose: 'profile_processing', policyVersion: '2026-11' })
  if (share) await grantConsent(t.prisma, v, { purpose: 'share_with_employers', policyVersion: '2026-11' })
  // Spec 0008: applying needs a ready profile.
  await makeReady(t.prisma, user.id)
  return { user, v: await viewerOf(user.id) }
}

// ---------------------------------------------------------------------------------------------
// Viewer (AC-17)

test('AC-17: no id, an unknown id and an erased user all resolve to the guest viewer', async () => {
  assert.equal(await resolveViewer(t.prisma, {}), GUEST_VIEWER)
  // A session with no issuedAt (one from before call 21) is a guest too.
  const known = await person(uniq('noissued'))
  assert.equal(await resolveViewer(t.prisma, { userId: known.id, method: 'google' }, { ownerEmails }), GUEST_VIEWER)
  assert.equal(await resolveViewer(t.prisma, { userId: known.id, issuedAt: 'yesterday', method: 'google' }, { ownerEmails }), GUEST_VIEWER)
  assert.equal(await viewerOf('0190c5d0-0000-7000-8000-000000000000'), GUEST_VIEWER)
  const gone = await t.prisma.user.create({ data: { email: uniq('erased'), erasedAt: new Date() } })
  assert.equal(await viewerOf(gone.id), GUEST_VIEWER)
})

test('AC-17: primary kind and approved employers come from the database, not the caller', async () => {
  const b = await base()
  assert.equal(b.ownerV.primaryKind, 'owner')
  assert.equal(b.adminV.primaryKind, 'admin')
  const plain = await person(uniq('plain'))
  assert.equal((await viewerOf(plain.id)).primaryKind, 'candidate')
  const { employer, memberV } = await approvedEmployerWithMember('Viewer Co')
  assert.equal(memberV.primaryKind, 'employer')
  assert.deepEqual([...memberV.approvedEmployerIds], [employer.id])
  const pending = await createEmployer(t.prisma, b.adminV, { name: 'Viewer Pending' })
  await addMember(t.prisma, b.adminV, { employerId: pending.id, userId: memberV.userId })
  const again = await viewerOf(memberV.userId)
  assert.equal(again.employerIds.length, 2)
  assert.deepEqual([...again.approvedEmployerIds], [employer.id], 'a pending employer is not approved')
  assert.ok(Object.isFrozen(again))
})

test('AC-17: owner emails are trimmed and compared in lower case; empty means no owner', () => {
  assert.deepEqual([...parseOwnerEmails(' A@YZI.test , b@yzi.test,, ')], ['a@yzi.test', 'b@yzi.test'])
  assert.equal(parseOwnerEmails('').size, 0)
  assert.equal(parseOwnerEmails(undefined).size, 0)
})

// ---------------------------------------------------------------------------------------------
// Users (AC-3, AC-4)

test('AC-3: emails and Indian phones are normalised, and anything else is refused', () => {
  assert.equal(normaliseEmail('  Priya@Example.COM '), 'priya@example.com')
  for (const bad of ['', 'no-at-sign', 'a@b', 'two words@x.com', `${'a'.repeat(250)}@x.com`]) {
    assert.throws(() => normaliseEmail(bad), (e) => e.status === 422 && e.body.field === 'email', bad)
  }
  // Spec 0020 (indianMobile): a leading 0 on an 11 digit number is dropped too.
  for (const ok of ['9876543210', '+91 98765 43210', '91-98765-43210', '(+91) 98765 43210', '09876543210']) {
    assert.equal(normaliseIndianPhone(ok), '+919876543210', ok)
  }
  for (const bad of ['5876543210', '98765432', '+1 4155550100', '009876543210', '']) {
    assert.throws(() => normaliseIndianPhone(bad), (e) => e.status === 422 && e.body.field === 'phone', bad)
  }
})

test('sign in fills an empty name and a missing Google id, but never overwrites them', async () => {
  const email = uniq('signin')
  const phone = nextPhone()
  const { user: first } = await signInWithTypedEmail(t.prisma, { email, phone, msg91Verified: true })
  assert.equal(first.name, '')
  const google = { email, emailVerified: true, googleSub: `g-${email}`, phoneOnFile: { confirm: true, phone, msg91Verified: true } }
  const { user: second } = await signInWithGoogle(t.prisma, { ...google, name: 'Kiran' })
  assert.equal(second.name, 'Kiran')
  assert.equal(second.googleSub, `g-${email}`)
  const { user: third } = await signInWithGoogle(t.prisma, { ...google, name: 'Someone Else' })
  assert.equal(third.name, 'Kiran')
  assert.equal(third.emailVerifiedAt.getTime(), second.emailVerifiedAt.getTime(), 'first verification time kept')
  const log = await t.prisma.activityLog.findMany({ where: { entityId: first.id }, orderBy: { id: 'asc' } })
  assert.equal(log[0].action, 'created')
  assert.ok(log.some((r) => r.field === 'google_sub' && r.newValue == null), 'google_sub is personal, logged without value')
})

test('a guest cannot set a phone or a birth date; a birth date in the future is refused', async () => {
  assert.deepEqual(await httpError(setVerifiedPhone(t.prisma, GUEST_VIEWER, { phone: '9876543210', msg91Verified: true })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  assert.deepEqual(await httpError(setBirthDate(t.prisma, GUEST_VIEWER, '2000-01-01')), { status: 403, body: { error: 'forbidden' } })
  const u = await person(uniq('future'), { birthDate: null })
  assert.deepEqual(await httpError(setBirthDate(t.prisma, await viewerOf(u.id), '2026-11-30', { today: TODAY })), {
    status: 422,
    body: { error: 'invalid', field: 'birth_date' },
  })
  assert.deepEqual(await httpError(setVerifiedPhone(t.prisma, await viewerOf(u.id), { phone: '123', msg91Verified: true })), {
    status: 422,
    body: { error: 'invalid', field: 'phone' },
  })
})

test('AC-3: a google_sub is unique in the database itself', async () => {
  const sub = `dup-${uniq('sub')}`
  await t.prisma.user.create({ data: { email: uniq('sub-a'), googleSub: sub } })
  assert.equal((await httpError(inTx((tx) => tx.user.create({ data: { email: uniq('sub-b'), googleSub: sub } })))).status, 409)
})

// ---------------------------------------------------------------------------------------------
// Tags

test('tags: only admins write, slugs are checked, a (kind, slug) pair is unique', async () => {
  const b = await base()
  const plain = await viewerOf((await person(uniq('tagger'))).id)
  assert.deepEqual(await httpError(createTag(t.prisma, plain, { kind: 'skill', slug: 'x', label: 'X' })), { status: 403, body: { error: 'forbidden' } })
  assert.deepEqual(await httpError(createTag(t.prisma, b.adminV, { kind: 'skill', slug: 'Bad Slug', label: 'X' })), {
    status: 422,
    body: { error: 'invalid', field: 'slug' },
  })
  assert.deepEqual(await httpError(createTag(t.prisma, b.adminV, { kind: 'mood', slug: 'x', label: 'X' })), {
    status: 422,
    body: { error: 'invalid', field: 'kind' },
  })
  assert.deepEqual(await httpError(createTag(t.prisma, b.adminV, { kind: 'city', slug: 'pune', label: 'Pune again' })), {
    status: 409,
    body: { error: 'conflict' },
  })
  // The same slug under another kind is fine.
  assert.ok(await createTag(t.prisma, b.adminV, { kind: 'skill', slug: 'pune', label: 'Pune dialect' }))
})

test('tags: a deactivated tag leaves the list and cannot be attached to a new row', async () => {
  const b = await base()
  const temp = await createTag(t.prisma, b.adminV, { kind: 'city', slug: 'oldtown', label: 'Old Town' })
  await setTagActive(t.prisma, b.adminV, { id: temp.id, active: false })
  assert.ok(!(await listTags(t.prisma, { kind: 'city' })).some((x) => x.id === temp.id))
  const { employer } = await approvedEmployerWithMember('Inactive Tag Co')
  assert.deepEqual(await httpError(createOpportunity(t.prisma, b.adminV, oppInput(b, employer.id, { cityTagId: temp.id }))), {
    status: 422,
    body: { error: 'invalid', field: 'city_tag_id' },
  })
  // A repeated skill id is refused too.
  assert.deepEqual(
    await httpError(createOpportunity(t.prisma, b.adminV, oppInput(b, employer.id, { skillTagIds: [b.skill.id, b.skill.id] }))),
    { status: 422, body: { error: 'invalid', field: 'skill_tag_ids' } },
  )
  assert.deepEqual(await httpError(setTagActive(t.prisma, b.adminV, { id: temp.id, active: 'no' })), {
    status: 422,
    body: { error: 'invalid', field: 'active' },
  })
})

// ---------------------------------------------------------------------------------------------
// Consents (AC-13)

test('AC-13: consents need a signed in user, a known purpose and a policy version', async () => {
  const u = await viewerOf((await person(uniq('consent'))).id)
  assert.deepEqual(await httpError(grantConsent(t.prisma, GUEST_VIEWER, { purpose: 'marketing', policyVersion: 'v' })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  assert.deepEqual(await httpError(grantConsent(t.prisma, u, { purpose: 'selling_data', policyVersion: 'v' })), {
    status: 422,
    body: { error: 'invalid', field: 'purpose' },
  })
  assert.deepEqual(await httpError(grantConsent(t.prisma, u, { purpose: 'marketing', policyVersion: '  ' })), {
    status: 422,
    body: { error: 'invalid', field: 'policy_version' },
  })
  assert.deepEqual(await httpError(withdrawConsent(t.prisma, u, { purpose: 'marketing' })), { status: 404, body: { error: 'not_found' } })
  await grantConsent(t.prisma, u, { purpose: 'marketing', policyVersion: 'v1' })
  assert.deepEqual((await listOwnConsents(t.prisma, u)).map((c) => c.purpose), ['marketing'])
  const withdrawn = await withdrawConsent(t.prisma, u, { purpose: 'marketing' })
  assert.ok(withdrawn.withdrawnAt)
  assert.deepEqual(await listOwnConsents(t.prisma, u), [])
})

test('AC-13: the database allows one active guardian consent per user', async () => {
  const u = await person(uniq('ward'), { birthDate: '2010-01-01' })
  const row = { userId: u.id, guardianName: 'Parent', relation: 'mother', guardianPhone: '+919811100000', policyVersion: 'v1' }
  await t.prisma.guardianConsent.create({ data: row })
  assert.equal((await httpError(inTx((tx) => tx.guardianConsent.create({ data: row })))).status, 409)
  await t.prisma.guardianConsent.updateMany({ where: { userId: u.id }, data: { withdrawnAt: new Date() } })
  assert.ok(await t.prisma.guardianConsent.create({ data: row }), 'after withdrawing, a new one may be added')
})

// ---------------------------------------------------------------------------------------------
// Employers

test('an employer signing up starts pending and becomes its owner member', async () => {
  const signer = await person(uniq('founder'))
  const v = await viewerOf(signer.id)
  const e = await createEmployer(t.prisma, v, { name: '  Fresh Bakes  ', showName: true, maskedLabel: 'Hacked' })
  assert.equal(e.approvalStatus, 'pending')
  assert.equal(e.name, 'Fresh Bakes')
  assert.equal(e.showName, false, 'an employer cannot unmask itself')
  assert.equal(e.maskedLabel, 'A company')
  const membership = await t.prisma.employerMember.findUnique({ where: { employerId_userId: { employerId: e.id, userId: signer.id } } })
  assert.equal(membership.role, 'owner')
  assert.deepEqual(await httpError(createEmployer(t.prisma, GUEST_VIEWER, { name: 'Nobody' })), { status: 403, body: { error: 'forbidden' } })
  // Spec 0020: refusals now carry a plain message too.
  assert.deepEqual(await httpError(createEmployer(t.prisma, v, { name: '   ' })), { status: 422, body: { error: 'invalid', field: 'name', message: 'Please enter at least 2 characters' } })
})

test('only admins and owner members edit an employer or add members', async () => {
  const b = await base()
  const { employer, memberV: ownerMember } = await approvedEmployerWithMember('Edit Rights Co')
  const plainMember = await person(uniq('staff'))
  await addMember(t.prisma, ownerMember, { employerId: employer.id, userId: plainMember.id })
  const staffV = await viewerOf(plainMember.id)
  const current = await t.prisma.employer.findUnique({ where: { id: employer.id } })
  assert.deepEqual(await httpError(updateEmployer(t.prisma, staffV, { id: employer.id, version: current.version, data: { website: 'x' } })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  assert.deepEqual(await httpError(addMember(t.prisma, staffV, { employerId: employer.id, userId: b.adminUser.id })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  const outsider = await viewerOf((await person(uniq('outsider'))).id)
  // Approved employers are public, so an outsider can see it, but may not edit it.
  assert.deepEqual(await httpError(updateEmployer(t.prisma, outsider, { id: employer.id, version: current.version, data: { website: 'x' } })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  assert.deepEqual(await httpError(addMember(t.prisma, outsider, { employerId: employer.id, userId: outsider.userId })), {
    status: 404,
    body: { error: 'not_found' },
  })
  assert.deepEqual(await httpError(addMember(t.prisma, ownerMember, { employerId: employer.id, userId: plainMember.id })), {
    status: 409,
    body: { error: 'conflict' },
  })
})

test('the default masked label follows city and industry; an admin written label is kept', async () => {
  const b = await base()
  let e = await createEmployer(t.prisma, b.adminV, { name: 'Label Co', cityTagId: b.pune.id, industryTagId: b.retail.id })
  assert.equal(e.maskedLabel, 'A Pune Retail company')
  e = await updateEmployer(t.prisma, b.adminV, { id: e.id, version: e.version, data: { cityTagId: b.nagpur.id } })
  assert.equal(e.maskedLabel, 'A Nagpur Retail company')
  e = await updateEmployer(t.prisma, b.adminV, { id: e.id, version: e.version, data: { maskedLabel: 'A family run shop' } })
  e = await updateEmployer(t.prisma, b.adminV, { id: e.id, version: e.version, data: { cityTagId: b.pune.id } })
  assert.equal(e.maskedLabel, 'A family run shop')
})

test('listEmployers: admins see all, members their own, guests none', async () => {
  const b = await base()
  const { employer, memberV } = await approvedEmployerWithMember('List Co')
  const mine = await listEmployers(t.prisma, memberV)
  assert.deepEqual(mine.items.map((x) => x.id), [employer.id])
  assert.deepEqual(await listEmployers(t.prisma, GUEST_VIEWER), { items: [], nextCursor: null })
  const all = await listEmployers(t.prisma, b.adminV, { limit: 50 })
  assert.ok(all.items.length > 1)
  const approvedOnly = await listEmployers(t.prisma, b.adminV, { status: 'approved', limit: 50 })
  assert.ok(approvedOnly.items.every((x) => x.approvalStatus === 'approved'))
})

// ---------------------------------------------------------------------------------------------
// Opportunities (AC-12, AC-16)

test('an employer edits its own opportunity only while it is submitted', async () => {
  const b = await base()
  const { employer, memberV } = await approvedEmployerWithMember('Submit Co')
  let opp = await createOpportunity(t.prisma, memberV, oppInput(b, employer.id))
  assert.equal(opp.status, 'submitted')
  opp = await updateOpportunity(t.prisma, memberV, { id: opp.id, version: opp.version, data: { perks: 'Tea' } }, { today: TODAY })
  assert.equal(opp.perks, 'Tea')
  // A member cannot set the admin only fields.
  opp = await updateOpportunity(t.prisma, memberV, { id: opp.id, version: opp.version, data: { maskedLabelOverride: 'X', ownerAdminId: memberV.userId } }, { today: TODAY })
  assert.equal(opp.maskedLabelOverride, null)
  assert.equal(opp.ownerAdminId, null)
  opp = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: opp.id, version: opp.version, to: 'draft' })
  assert.deepEqual(await httpError(updateOpportunity(t.prisma, memberV, { id: opp.id, version: opp.version, data: { perks: 'Bus' } }, { today: TODAY })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  // An outsider or a guest cannot create one for this employer.
  const outsider = await viewerOf((await person(uniq('other'))).id)
  assert.deepEqual(await httpError(createOpportunity(t.prisma, outsider, oppInput(b, employer.id))), { status: 404, body: { error: 'not_found' } })
  assert.deepEqual(await httpError(createOpportunity(t.prisma, GUEST_VIEWER, oppInput(b, employer.id))), { status: 403, body: { error: 'forbidden' } })
})

test('replacing skill tags is logged as one tag_ids change', async () => {
  const b = await base()
  const { employer } = await approvedEmployerWithMember('Tag Log Co')
  const other = await createTag(t.prisma, b.adminV, { kind: 'skill', slug: `tally-${n}`, label: 'Tally' })
  const opp = await createOpportunity(t.prisma, b.adminV, oppInput(b, employer.id, { skillTagIds: [b.skill.id] }))
  const updated = await updateOpportunity(t.prisma, b.adminV, { id: opp.id, version: opp.version, data: { skillTagIds: [other.id] } }, { today: TODAY })
  assert.deepEqual(updated.tags.map((x) => x.tagId), [other.id])
  assert.equal(updated.version, opp.version + 1)
  const rows = await t.prisma.activityLog.findMany({ where: { entityId: opp.id, field: 'tag_ids' } })
  assert.deepEqual(rows.map((r) => [r.oldValue, r.newValue]), [[[b.skill.id], [other.id]]])
  // An update that does not mention tags leaves them alone.
  const untouched = await updateOpportunity(t.prisma, b.adminV, { id: opp.id, version: updated.version, data: { perks: 'Snacks' } }, { today: TODAY })
  assert.deepEqual(untouched.tags.map((x) => x.tagId), [other.id])
})

test('getByRef: a ref that is not a whole number in range, or unknown, is 404; guests always 404 (spec 0007)', async () => {
  const signedIn = await viewerOf((await person(uniq('reader'))).id)
  for (const ref of ['abc', '1001.5', 999, 0, -1, 9_999_999_999, '2147483647']) {
    assert.deepEqual(await httpError(getByRef(t.prisma, signedIn, ref, { today: TODAY })), { status: 404, body: { error: 'not_found' } }, String(ref))
  }
  const { employer } = await approvedEmployerWithMember('Guest Ref Co')
  const opp = await openOpportunity(employer.id)
  assert.deepEqual(await httpError(getByRef(t.prisma, GUEST_VIEWER, opp.ref, { today: TODAY })), { status: 404, body: { error: 'not_found' } })
})

test('admin and employer lists check who is asking', async () => {
  const b = await base()
  const { employer, memberV } = await approvedEmployerWithMember('Lists Co')
  await openOpportunity(employer.id)
  assert.deepEqual(await httpError(listForAdmin(t.prisma, memberV, {})), { status: 403, body: { error: 'forbidden' } })
  const { memberV: otherMember } = await approvedEmployerWithMember('Lists Other Co')
  assert.deepEqual(await httpError(listForEmployer(t.prisma, otherMember, { employerId: employer.id })), { status: 404, body: { error: 'not_found' } })
  const own = await listForEmployer(t.prisma, memberV, { employerId: employer.id, today: TODAY })
  assert.equal(own.items.length, 1)
  assert.equal(own.items[0].status, 'open')
  const adminOpen = await listForAdmin(t.prisma, b.adminV, { status: 'open', employerId: employer.id, today: TODAY })
  assert.equal(adminOpen.items.length, 1)
})

test('listPublicJobs pages through every public job once, newest first (spec 0007 call 20)', async () => {
  const { employer } = await approvedEmployerWithMember('Paging Co')
  const made = []
  for (let i = 0; i < 3; i++) {
    const o = await openOpportunity(employer.id, { title: `Paging role ${i}` })
    // published_at decides the order; give each a distinct time.
    await t.prisma.opportunity.update({ where: { id: o.id }, data: { publishedAt: new Date(Date.UTC(2026, 10, 20 + i)) } })
    made.push(o.ref)
  }
  const seen = []
  let cursor
  for (let page = 0; page < 50; page++) {
    const res = await listPublicJobs(t.prisma, { cursor, limit: 2, today: TODAY })
    seen.push(...res.items.map((x) => x.ref))
    if (!res.nextCursor) break
    cursor = res.nextCursor
  }
  assert.equal(new Set(seen).size, seen.length, 'no opportunity twice')
  const mineInOrder = seen.filter((id) => made.includes(id))
  assert.deepEqual(mineInOrder, [...made].reverse())
})

// ---------------------------------------------------------------------------------------------
// Applications (AC-4, AC-5, AC-12)

test('AC-4 (b): under 18 applies only with an active guardian consent whose OTP was verified', async () => {
  const { employer } = await approvedEmployerWithMember('Teen Jobs Co')
  const opp = await openOpportunity(employer.id)
  const teen = await person(uniq('teen'), { birthDate: '2010-03-03' })
  const v = await viewerOf(teen.id)
  const guardian = await t.prisma.guardianConsent.create({
    data: { userId: teen.id, guardianName: 'Parent', relation: 'father', guardianPhone: '+919822200000', policyVersion: 'v1' },
  })
  assert.deepEqual(await httpError(apply(t.prisma, v, { opportunityId: opp.id, consent: true }, { today: TODAY })), { status: 422, body: { error: 'age_rule' } })
  await t.prisma.guardianConsent.update({ where: { id: guardian.id }, data: { otpVerifiedAt: new Date() } })
  await makeReady(t.prisma, teen.id)
  assert.equal((await apply(t.prisma, v, { opportunityId: opp.id, consent: true }, { today: TODAY })).status, 'applied')
})

test('apply: guests, unknown opportunities, long notes and pending erasure are refused', async () => {
  const { employer } = await approvedEmployerWithMember('Apply Errors Co')
  const opp = await openOpportunity(employer.id)
  const c = await candidate()
  assert.deepEqual(await httpError(apply(t.prisma, GUEST_VIEWER, { opportunityId: opp.id }, { today: TODAY })), { status: 403, body: { error: 'forbidden' } })
  assert.deepEqual(await httpError(apply(t.prisma, c.v, { opportunityId: '0190c5d0-0000-7000-8000-000000000000' }, { today: TODAY })), {
    status: 404,
    body: { error: 'not_found' },
  })
  assert.deepEqual(await httpError(apply(t.prisma, c.v, { opportunityId: opp.id, note: 'x'.repeat(2001) }, { today: TODAY })), {
    status: 422,
    body: { error: 'invalid', field: 'note' },
  })
  await t.prisma.user.update({ where: { id: c.user.id }, data: { erasureRequestedAt: new Date() } })
  assert.deepEqual(await httpError(apply(t.prisma, c.v, { opportunityId: opp.id }, { today: TODAY })), {
    status: 422,
    body: { error: 'erasure_pending' },
  })
})

test('AC-5: a candidate withdraws their own selected application, and cannot apply to it again', async () => {
  const b = await base()
  const { employer } = await approvedEmployerWithMember('Withdraw Co')
  const opp = await openOpportunity(employer.id)
  const c = await candidate()
  let app = await apply(t.prisma, c.v, { opportunityId: opp.id }, { today: TODAY })
  for (const to of ['shortlisted', 'submitted_to_employer', 'selected']) {
    app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to })
  }
  const v = await viewerOf(c.user.id)
  app = await changeStatus(t.prisma, v, { entity: 'application', id: app.id, version: app.version, to: 'withdrawn' })
  assert.equal(app.status, 'withdrawn')
  assert.deepEqual(await httpError(apply(t.prisma, v, { opportunityId: opp.id }, { today: TODAY })), { status: 409, body: { error: 'not_eligible' } })
  // An admin withdrawing needs a reason (AC-9).
  const c2 = await candidate()
  const app2 = await apply(t.prisma, c2.v, { opportunityId: opp.id }, { today: TODAY })
  assert.deepEqual(await httpError(changeStatus(t.prisma, b.adminV, { entity: 'application', id: app2.id, version: app2.version, to: 'withdrawn' })), {
    status: 422,
    body: { error: 'reason_required' },
  })
})

test('suggest is admin only, and a second suggestion for the pair answers 409 with its id', async () => {
  const b = await base()
  const { employer, memberV } = await approvedEmployerWithMember('Suggest Co')
  const opp = await openOpportunity(employer.id)
  const c = await candidate()
  const profile = await ensureMinimalProfile(t.prisma, c.v, { today: TODAY })
  assert.deepEqual(await httpError(suggest(t.prisma, memberV, { opportunityId: opp.id, candidateProfileId: profile.id })), {
    status: 403,
    body: { error: 'forbidden' },
  })
  const s = await suggest(t.prisma, b.adminV, { opportunityId: opp.id, candidateProfileId: profile.id, matchReason: 'billing' })
  assert.deepEqual(await httpError(suggest(t.prisma, b.adminV, { opportunityId: opp.id, candidateProfileId: profile.id })), {
    status: 409,
    body: { error: 'conflict', applicationId: s.id },
  })
})

test('requestIntro: an approved employer asks for a candidate it may browse, against its own opportunity', async () => {
  const { employer, memberV } = await approvedEmployerWithMember('Intro Co')
  const opp = await openOpportunity(employer.id)
  const sharing = await candidate()
  const p1 = await ensureMinimalProfile(t.prisma, sharing.v, { today: TODAY })
  const row = await requestIntro(t.prisma, memberV, { opportunityId: opp.id, candidateProfileId: p1.id }, { today: TODAY })
  assert.equal(row.origin, 'employer_requested')
  assert.equal(row.status, 'shortlisted')
  // Hidden from the candidate until they apply or YZI submits it.
  assert.deepEqual(await httpError(getApplication(t.prisma, await viewerOf(sharing.user.id), row.id, { today: TODAY })), {
    status: 404,
    body: { error: 'not_found' },
  })
  // A second request for the pair is a conflict with no id.
  assert.deepEqual(await httpError(requestIntro(t.prisma, memberV, { opportunityId: opp.id, candidateProfileId: p1.id }, { today: TODAY })), {
    status: 409,
    body: { error: 'conflict' },
  })
  // A candidate who does not share with employers is invisible to them.
  const notSharing = await candidate({ share: false })
  const p2 = await ensureMinimalProfile(t.prisma, notSharing.v, { today: TODAY })
  assert.deepEqual(await httpError(requestIntro(t.prisma, memberV, { opportunityId: opp.id, candidateProfileId: p2.id }, { today: TODAY })), {
    status: 404,
    body: { error: 'not_found' },
  })
  // A member of a pending employer cannot request at all.
  const b = await base()
  const pending = await createEmployer(t.prisma, b.adminV, { name: 'Intro Pending' })
  const pendingMember = await person(uniq('pm'))
  await addMember(t.prisma, b.adminV, { employerId: pending.id, userId: pendingMember.id })
  assert.deepEqual(
    await httpError(requestIntro(t.prisma, await viewerOf(pendingMember.id), { opportunityId: opp.id, candidateProfileId: p1.id }, { today: TODAY })),
    { status: 404, body: { error: 'not_found' } },
  )
})

test('AC-12: getApplication shows each viewer only what they may see', async () => {
  const b = await base()
  const { employer, memberV } = await approvedEmployerWithMember('Read Co')
  const opp = await openOpportunity(employer.id)
  const c = await candidate()
  let app = await apply(t.prisma, c.v, { opportunityId: opp.id, note: 'Evenings only' }, { today: TODAY })
  // Before YZI submits it, the employer cannot read it.
  assert.deepEqual(await httpError(getApplication(t.prisma, memberV, app.id, { today: TODAY })), { status: 404, body: { error: 'not_found' } })
  app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'shortlisted', reason: 'fits' })
  app = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: app.id, version: app.version, to: 'submitted_to_employer' })
  const employerView = await getApplication(t.prisma, memberV, app.id, { today: TODAY })
  assert.equal(employerView.note, 'Evenings only')
  assert.equal(employerView.candidate.name, 'Meera')
  assert.doesNotMatch(JSON.stringify(employerView), /repos\.test|\+91|1995-06-15/)
  const own = await getApplication(t.prisma, await viewerOf(c.user.id), app.id, { today: TODAY })
  assert.equal(own.status, 'submitted_to_employer')
  const adminView = await getApplication(t.prisma, b.adminV, app.id, { today: TODAY })
  assert.equal(adminView.candidate.user.email, c.user.email)
  const stranger = await candidate()
  assert.deepEqual(await httpError(getApplication(t.prisma, await viewerOf(stranger.user.id), app.id, { today: TODAY })), {
    status: 404,
    body: { error: 'not_found' },
  })
  assert.deepEqual(await httpError(getApplication(t.prisma, GUEST_VIEWER, app.id, { today: TODAY })), { status: 404, body: { error: 'not_found' } })
})

test('AC-12 (review major 2): an employer reads a candidate profile only through its own submitted application', async () => {
  const b = await base()
  const { employer, memberV } = await approvedEmployerWithMember('Profile Gate Co')
  const { employer: otherEmployer } = await approvedEmployerWithMember('Profile Gate Other')
  const opp = await openOpportunity(employer.id)
  const otherOpp = await openOpportunity(otherEmployer.id)
  const c = await candidate()
  const profile = await ensureMinimalProfile(t.prisma, c.v, { today: TODAY })
  const read = () => getProfile(t.prisma, memberV, profile.id, 'employer_application', { today: TODAY })
  const notFoundBody = { status: 404, body: { error: 'not_found' } }

  // No application at all: the profile id alone (for example from the browse view) is not enough.
  assert.deepEqual(await httpError(read()), notFoundBody)
  assert.ok(await getProfile(t.prisma, memberV, profile.id, 'employer_browse', { today: TODAY }), 'browsing is still allowed')

  // Submitted to ANOTHER employer: still nothing for this one.
  let elsewhere = await apply(t.prisma, c.v, { opportunityId: otherOpp.id }, { today: TODAY })
  elsewhere = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: elsewhere.id, version: elsewhere.version, to: 'shortlisted' })
  await changeStatus(t.prisma, b.adminV, { entity: 'application', id: elsewhere.id, version: elsewhere.version, to: 'submitted_to_employer' })
  assert.deepEqual(await httpError(read()), notFoundBody)

  // Applied to THIS employer but not yet submitted by YZI: still nothing.
  let mine = await apply(t.prisma, await viewerOf(c.user.id), { opportunityId: opp.id }, { today: TODAY })
  assert.deepEqual(await httpError(read()), notFoundBody)

  // Submitted to this employer: now the application view of the profile is allowed, without contact details.
  mine = await changeStatus(t.prisma, b.adminV, { entity: 'application', id: mine.id, version: mine.version, to: 'shortlisted' })
  await changeStatus(t.prisma, b.adminV, { entity: 'application', id: mine.id, version: mine.version, to: 'submitted_to_employer' })
  const view = await read()
  assert.equal(view.id, profile.id)
  assert.doesNotMatch(JSON.stringify(view), /repos\.test|\+91|1995-06-15/)

  // A member of a pending employer, or a guest, never gets it.
  const pending = await createEmployer(t.prisma, b.adminV, { name: 'Profile Gate Pending' })
  const pendingUser = await person(uniq('pg'))
  await addMember(t.prisma, b.adminV, { employerId: pending.id, userId: pendingUser.id })
  assert.deepEqual(await httpError(getProfile(t.prisma, await viewerOf(pendingUser.id), profile.id, 'employer_application', { today: TODAY })), notFoundBody)
  assert.deepEqual(await httpError(getProfile(t.prisma, GUEST_VIEWER, profile.id, 'employer_application', { today: TODAY })), notFoundBody)
})

// ---------------------------------------------------------------------------------------------
// Status changes (AC-9, AC-10, AC-11)

test('AC-10: a stale version answers 409 before the move is even judged', async () => {
  const b = await base()
  const { employer } = await approvedEmployerWithMember('Stale First Co')
  const d = await createOpportunity(t.prisma, b.adminV, oppInput(b, employer.id))
  assert.deepEqual(await httpError(changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: d.id, version: d.version + 5, to: 'filled' })), {
    status: 409,
    body: { error: 'stale_version' },
  })
  assert.deepEqual(await httpError(changeStatus(t.prisma, b.adminV, { entity: 'engagement', id: d.id, version: 1, to: 'accepted' })), {
    status: 404,
    body: { error: 'not_found' },
  })
  assert.deepEqual(await httpError(changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: d.id, version: 'x', to: 'open' })), {
    status: 422,
    body: { error: 'invalid', field: 'version' },
  })
})

test('opportunity side effects: published_at is set once, closed_at follows filled and open', async () => {
  const b = await base()
  const { employer } = await approvedEmployerWithMember('Side Effects Co')
  let o = await openOpportunity(employer.id)
  const firstPublished = o.publishedAt.getTime()
  o = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: o.id, version: o.version, to: 'filled' })
  assert.ok(o.closedAt)
  o = await changeStatus(t.prisma, b.adminV, { entity: 'opportunity', id: o.id, version: o.version, to: 'open' })
  assert.equal(o.closedAt, null)
  assert.equal(o.publishedAt.getTime(), firstPublished, 'reopening keeps the first publish time')
})

test('AC-11: an override to rejected pauses the employer open opportunities too', async () => {
  const b = await base()
  const { employer } = await approvedEmployerWithMember('Reject Cascade Co')
  const o = await openOpportunity(employer.id)
  const e = await t.prisma.employer.findUnique({ where: { id: employer.id } })
  const moved = await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: e.id, version: e.version, to: 'rejected', override: true, reason: 'fake documents' })
  assert.equal(moved.approvalStatus, 'rejected')
  const after = await t.prisma.opportunity.findUnique({ where: { id: o.id } })
  assert.equal(after.status, 'paused')
  assert.equal(after.statusReason, 'employer_suspended')
})

test('AC-9: approving an employer records who approved it and when', async () => {
  const b = await base()
  const e = await createEmployer(t.prisma, b.adminV, { name: 'Approver Co' })
  const approved = await changeStatus(t.prisma, b.adminV, { entity: 'employer', id: e.id, version: e.version, to: 'approved' })
  assert.equal(approved.approvedById, b.adminUser.id)
  assert.ok(approved.approvedAt)
  // A member cannot approve their own employer.
  const founder = await person(uniq('selfapprove'))
  const fv = await viewerOf(founder.id)
  const own = await createEmployer(t.prisma, fv, { name: 'Self Approve Co' })
  assert.deepEqual(await httpError(changeStatus(t.prisma, await viewerOf(founder.id), { entity: 'employer', id: own.id, version: own.version, to: 'approved' })), {
    status: 422,
    body: { error: 'invalid_transition' },
  })
})

// ---------------------------------------------------------------------------------------------
// Admins (AC-17)

test('AC-17: grants for unknown or erasing users are refused; revoking with no grant is 404; listing is owners only', async () => {
  const b = await base()
  assert.deepEqual(await httpError(grantAdmin(t.prisma, b.ownerV, { userId: '0190c5d0-0000-7000-8000-000000000000' })), {
    status: 404,
    body: { error: 'not_found' },
  })
  const leaving = await person(uniq('leaving'))
  await t.prisma.user.update({ where: { id: leaving.id }, data: { erasureRequestedAt: new Date() } })
  assert.deepEqual(await httpError(grantAdmin(t.prisma, b.ownerV, { userId: leaving.id })), { status: 404, body: { error: 'not_found' } })
  const plain = await person(uniq('nogrant'))
  assert.deepEqual(await httpError(revokeAdmin(t.prisma, b.ownerV, { userId: plain.id }, { ownerEmails })), { status: 404, body: { error: 'not_found' } })
  assert.deepEqual(await httpError(revokeAdmin(t.prisma, b.adminV, { userId: plain.id }, { ownerEmails })), { status: 403, body: { error: 'forbidden' } })
  assert.deepEqual(await httpError(listAdmins(t.prisma, b.adminV)), { status: 403, body: { error: 'forbidden' } })
  const list = await listAdmins(t.prisma, b.ownerV)
  assert.ok(list.every((g) => typeof g.emailVerified === 'boolean' && g.grantedAt))
})
