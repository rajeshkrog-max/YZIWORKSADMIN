// Spec 0006, AC-12: what each viewer may see. Plain objects shaped like the Prisma rows with the
// relations in server/db/includes.js. The database level versions of these checks are in
// server/db/marketplaceModel.test.js. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GUEST_VIEWER,
  canManageJobs,
  isMatchable,
  projectApplication,
  projectAssessment,
  projectEmployer,
  projectFile,
  projectOpportunity,
  projectProfile,
  projectUser,
} from './projections.js'

const TODAY = '2026-11-29'
const D = (s) => new Date(`${s}T00:00:00Z`)

const pune = { id: 'tag-pune', kind: 'city', slug: 'pune', label: 'Pune', state: 'Maharashtra' }
const fullTime = { id: 'tag-ft', kind: 'engagement_type', slug: 'full_time', label: 'Full time' }

const employer = {
  id: 'emp-1',
  name: 'Acme Foods',
  maskedLabel: 'A Pune Food company',
  showName: false,
  website: 'https://acme.example',
  gstin: '27AAAAA0000A1Z5',
  contactName: 'Ravi',
  contactPhone: '+919800000000',
  registeredAddress: 'Somewhere',
  approvalStatus: 'approved',
  ownerAdminId: 'admin-1',
  version: 1,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
}

const opportunity = {
  id: 'opp-1',
  ref: 1001,
  slug: 'acme-foods-packer-pune',
  employerId: 'emp-1',
  employer,
  companyName: 'Acme Foods',
  maskedCompanyName: '********',
  active: true,
  visible: true,
  masked: true,
  title: 'Acme Foods packer',
  description: 'Work at ACME FOODS warehouse.',
  responsibilities: 'Pack for acme foods',
  qualifications: null,
  workMode: 'on_site',
  engagementTypeTag: fullTime,
  cityTag: pune,
  tags: [],
  payMinPaise: 1500000,
  payMaxPaise: 2000000,
  payUnit: 'month',
  payDisclosed: true,
  openings: 2,
  applyBy: D('2026-11-29'),
  status: 'open',
  statusReason: null,
  createdById: 'admin-1',
  ownerAdminId: 'admin-1',
  version: 3,
}

const consent = (purpose, withdrawnAt = null) => ({ purpose, withdrawnAt })
const candidateUser = (over = {}) => ({
  id: 'user-c',
  email: 'priya@example.com',
  phone: '+919811111111',
  name: 'Priya',
  birthDate: D('2000-05-05'),
  legacySeraUser: false,
  emailVerifiedAt: new Date('2026-11-20T00:00:00Z'),
  erasureRequestedAt: null,
  erasedAt: null,
  consents: [consent('profile_processing'), consent('share_with_employers')],
  guardianConsents: [],
  ...over,
})
const profile = (userOver = {}) => ({
  id: 'prof-1',
  userId: 'user-c',
  user: candidateUser(userOver),
  headline: 'Packer',
  about: 'Hi',
  cityTag: pune,
  resumeFileId: 'file-1',
  linkedinUrl: 'https://linkedin.example/priya',
  expectedPayPaise: 1800000,
  expectedPayUnit: 'month',
  yearsExperience: 2,
  availability: 'available_now',
  showSeraReport: true,
  version: 1,
})

const admin = { ...GUEST_VIEWER, userId: 'admin-1', primaryKind: 'admin', isAdmin: true, emailVerified: true }
const member = { ...GUEST_VIEWER, userId: 'user-e', primaryKind: 'employer', employerIds: ['emp-1'], approvedEmployerIds: ['emp-1'] }
const otherMember = { ...GUEST_VIEWER, userId: 'user-x', primaryKind: 'employer', employerIds: ['emp-2'], approvedEmployerIds: ['emp-2'] }
const candidate = { ...GUEST_VIEWER, userId: 'user-c', primaryKind: 'candidate', candidateProfileId: 'prof-1' }

const hr = { ...GUEST_VIEWER, userId: 'hr-1', primaryKind: 'hr', isHr: true, canManageJobs: true, emailVerified: true }

test('spec 0007: guests never get a job from projectOpportunity (they read the view public_jobs)', () => {
  assert.equal(projectOpportunity(opportunity, GUEST_VIEWER, { today: TODAY }), null)
})

test('spec 0007 AC-12, AC-17: a signed in person sees the real name and no switch, status or employer id', () => {
  const view = projectOpportunity(opportunity, candidate, { today: TODAY })
  assert.equal(view.company, 'Acme Foods')
  assert.equal(view.title, 'Acme Foods packer')
  assert.equal(view.slug, opportunity.slug)
  for (const k of ['active', 'visible', 'masked', 'status', 'employerId', 'companyName', 'maskedCompanyName', 'employer']) {
    assert.equal(k in view, false, k)
  }
  assert.doesNotMatch(JSON.stringify(view), /emp-1|website|gstin|contact/)
  assert.deepEqual([view.expired, view.canApply], [false, true])
  const o3 = projectOpportunity({ ...opportunity, payDisclosed: false }, candidate, { today: TODAY })
  assert.equal('payMinPaise' in o3, false)
})

test('spec 0007 AC-14, AC-15: hidden is null for non HR; expired keeps the job but stops applying', () => {
  assert.equal(projectOpportunity({ ...opportunity, visible: false }, candidate, { today: TODAY }), null)
  assert.equal(projectOpportunity({ ...opportunity, status: 'draft' }, candidate, { today: TODAY }), null)
  assert.equal(projectOpportunity({ ...opportunity, status: 'draft' }, otherMember, { today: TODAY }), null)
  const late = projectOpportunity(opportunity, candidate, { today: '2026-11-30' })
  assert.deepEqual([late.expired, late.canApply], [true, false])
  const off = projectOpportunity({ ...opportunity, active: false }, candidate, { today: TODAY })
  assert.deepEqual([off.expired, off.canApply], [true, false])
  const filled = projectOpportunity({ ...opportunity, status: 'filled' }, candidate, { today: TODAY })
  assert.equal(filled.expired, true)
})

test('spec 0007 AC-1, AC-10: HR sees the switches and both names, but not the employer private fields', () => {
  assert.equal(canManageJobs(hr), true)
  assert.equal(canManageJobs(candidate), false)
  const view = projectOpportunity({ ...opportunity, visible: false }, hr, { today: TODAY })
  assert.deepEqual([view.active, view.visible, view.masked, view.companyName, view.maskedCompanyName], [true, false, true, 'Acme Foods', '********'])
  assert.deepEqual(view.employer, { id: 'emp-1', name: 'Acme Foods', approvalStatus: 'approved' })
  assert.doesNotMatch(JSON.stringify(view), /gstin|contactPhone/)
})

test('the owning employer and admins see the real opportunity in any status', () => {
  const m = projectOpportunity({ ...opportunity, status: 'submitted' }, member, { today: TODAY })
  assert.equal(m.title, 'Acme Foods packer')
  assert.equal(m.status, 'submitted')
  assert.equal(m.ownerAdminId, undefined)
  const a = projectOpportunity({ ...opportunity, status: 'rejected' }, admin, { today: TODAY })
  assert.equal(a.ownerAdminId, 'admin-1')
  assert.equal(a.employer.gstin, '27AAAAA0000A1Z5')
  // A member of a suspended employer is not "approved", so it only sees public rows.
  const suspended = { ...member, approvedEmployerIds: [] }
  assert.equal(projectOpportunity({ ...opportunity, status: 'draft' }, suspended, { today: TODAY }), null)
})

test('employers: own record in any status, others only when approved and masked', () => {
  assert.equal(projectEmployer({ ...employer, approvalStatus: 'pending' }, GUEST_VIEWER), null)
  assert.deepEqual(projectEmployer(employer, GUEST_VIEWER), { masked: true, label: 'A Pune Food company' })
  const pendingMember = { ...member, approvedEmployerIds: [] }
  assert.equal(projectEmployer({ ...employer, approvalStatus: 'pending' }, pendingMember).gstin, '27AAAAA0000A1Z5')
  assert.equal(projectEmployer(employer, member).ownerAdminId, undefined)
  assert.equal(projectEmployer(employer, admin).ownerAdminId, 'admin-1')
})

const application = (over = {}) => ({
  id: 'app-1',
  opportunityId: 'opp-1',
  candidateProfileId: 'prof-1',
  opportunity,
  candidateProfile: profile(),
  origin: 'applied',
  status: 'submitted_to_employer',
  statusReason: 'strong fit',
  candidateAppliedAt: new Date('2026-11-25T10:00:00Z'),
  submittedToEmployerAt: new Date('2026-11-26T10:00:00Z'),
  note: 'I can start Monday',
  matchReason: 'admin thinks so',
  version: 2,
  ...over,
})

test('the employer gets its application without contact, birth date, résumé or internal notes', () => {
  const view = projectApplication(application(), member, { today: TODAY })
  const json = JSON.stringify(view)
  for (const forbidden of ['priya@example.com', '+919811111111', '2000-05-05', 'file-1', 'linkedin', 'admin thinks so', 'strong fit', 'expectedPay']) {
    assert.ok(!json.includes(forbidden), `employer view leaks ${forbidden}`)
  }
  assert.equal(view.candidate.name, 'Priya')
  assert.equal(view.candidate.seraReportAvailable, true)
  // Another employer, and the same employer before YZI sent it, see nothing.
  assert.equal(projectApplication(application(), otherMember, { today: TODAY }), null)
  assert.equal(projectApplication(application({ submittedToEmployerAt: null, status: 'shortlisted' }), member, { today: TODAY }), null)
})

test('consent and age gate the employer view: share withdrawn, processing withdrawn, under 18, erasure', () => {
  const variants = [
    { consents: [consent('profile_processing'), consent('share_with_employers', new Date())] },
    { consents: [consent('profile_processing', new Date()), consent('share_with_employers')] },
    { birthDate: D('2010-01-01') },
    { birthDate: D('2010-01-01'), guardianConsents: [{ withdrawnAt: null, otpVerifiedAt: null }] },
    { erasureRequestedAt: new Date() },
  ]
  for (const userOver of variants) {
    const app = application({ candidateProfile: profile(userOver) })
    assert.equal(projectApplication(app, member, { today: TODAY }), null, JSON.stringify(userOver))
  }
  const guarded = application({
    candidateProfile: profile({ birthDate: D('2010-01-01'), guardianConsents: [{ withdrawnAt: null, otpVerifiedAt: new Date() }] }),
  })
  assert.ok(projectApplication(guarded, member, { today: TODAY }))
})

test('the candidate sees their own application once visible, never internal reasons', () => {
  const own = projectApplication(application(), candidate, { today: TODAY })
  assert.equal(own.status, 'submitted_to_employer')
  assert.equal(own.statusReason, undefined)
  assert.equal(own.matchReason, undefined)
  // Spec 0007 AC-17: signed in, the candidate sees the real company name; never the employer id or a status.
  assert.equal(own.opportunity.title, 'Acme Foods packer')
  assert.equal(own.opportunity.company, 'Acme Foods')
  assert.equal(own.opportunity.status, undefined)
  assert.doesNotMatch(JSON.stringify(own), /emp-1/i)

  const hidden = application({ origin: 'admin_suggested', status: 'shortlisted', candidateAppliedAt: null, submittedToEmployerAt: null })
  assert.equal(projectApplication(hidden, candidate, { today: TODAY }), null, 'an admin suggestion at shortlisted is hidden')
  const hiddenRejected = { ...hidden, status: 'rejected' }
  assert.equal(projectApplication(hiddenRejected, candidate, { today: TODAY }), null)
  assert.ok(projectApplication({ ...hidden, candidateAppliedAt: new Date() }, candidate, { today: TODAY }))
  // Erasure hides it from the person too.
  assert.equal(projectApplication(application({ candidateProfile: profile({ erasureRequestedAt: new Date() }) }), candidate, { today: TODAY }), null)
  // A guest sees nothing.
  assert.equal(projectApplication(application(), GUEST_VIEWER, { today: TODAY }), null)
})

test('profiles: browse view is skills, experience, availability and city only', () => {
  const browse = projectProfile(profile(), member, 'employer_browse', { today: TODAY })
  assert.deepEqual(Object.keys(browse).sort(), ['availability', 'availableFrom', 'city', 'hoursPerWeek', 'id', 'skills', 'yearsExperience'])
  assert.equal(projectProfile(profile(), GUEST_VIEWER, 'employer_browse', { today: TODAY }), null)
  assert.equal(projectProfile(profile(), member, 'admin', { today: TODAY }), null)
  assert.equal(projectProfile(profile(), member, 'own', { today: TODAY }), null)
  assert.equal(projectProfile(profile(), candidate, 'own', { today: TODAY }).user.email, 'priya@example.com')
  assert.equal(projectProfile(profile(), admin, 'admin', { today: TODAY }).matchable, true)
  assert.equal(projectProfile(profile(), candidate, 'nonsense'), null)
})

test('matchable needs the processing consent, no erasure and the age rule today', () => {
  assert.equal(isMatchable(candidateUser(), TODAY), true)
  assert.equal(isMatchable(candidateUser({ consents: undefined }), TODAY), false, 'relations not loaded count as no consent')
  assert.equal(isMatchable(candidateUser({ birthDate: null, legacySeraUser: true }), TODAY), true)
  assert.equal(isMatchable(candidateUser({ birthDate: null, legacySeraUser: true, emailVerifiedAt: null }), TODAY), false)
})

test('users, files and assessments', () => {
  const user = candidateUser({ googleSub: 'g-123' })
  assert.equal(projectUser(user, candidate).email, 'priya@example.com')
  assert.equal(projectUser(user, candidate).googleSub, undefined)
  assert.equal(projectUser(user, member), null)
  assert.equal(projectUser(user, admin).hasGoogleSignIn, true)
  const file = { id: 'file-1', kind: 'resume', bucket: 'b', r2Key: 'secret/key.pdf', contentType: 'application/pdf', sizeBytes: 10, uploadedById: 'user-c' }
  assert.doesNotMatch(JSON.stringify(projectFile(file, candidate)), /secret/)
  assert.doesNotMatch(JSON.stringify(projectFile(file, admin)), /secret/)
  assert.equal(projectFile(file, member), null)
  const attempt = { id: 'a1', userId: 'user-c', status: 'scored', score: 72, tips: 'speak up', answers: ['x'], scoredAt: new Date() }
  assert.deepEqual(Object.keys(projectAssessment(attempt, member, 'score')), ['score', 'scoredAt'])
  assert.equal(projectAssessment({ ...attempt, status: 'started' }, member, 'score'), null)
  assert.equal(projectAssessment(attempt, candidate).tips, 'speak up')
  assert.equal(projectAssessment(attempt, member), null)
})
