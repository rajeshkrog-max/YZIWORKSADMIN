// Viewer aware projections (spec 0006, AC-12, "Security model"). Pure: no database.
//
// Every read route passes a row (with the relations named in server/db/includes.js) and a viewer, and
// sends back only what the projection returns. `null` means "this viewer may not see this row" and the
// route answers 404, never 403, so the row's existence is not revealed.
//
// Deny by default: each projection names its fields one by one. A column added to the schema later is
// invisible to everyone (admins included) until it is added here on purpose.
//
// Per row the viewer is checked in this order: admin, then membership of that row's employer, then
// own row, then guest.
//
// The viewer comes from server/db/viewer.js:
//   { userId, primaryKind, isOwner, isAdmin, isHr, canManageJobs, emailVerified, employerIds, approvedEmployerIds,
//     candidateProfileId }
import { indiaToday, meetsAgeRule, toDateOnly } from './age.js'
import { canApplyTo, isExpired, isPublicJob } from './jobVisibility.js'
import { currentProfileConsent } from './profileRules.js'

export const GUEST_VIEWER = Object.freeze({
  userId: null,
  primaryKind: 'guest',
  isOwner: false,
  isAdmin: false,
  emailVerified: false,
  employerIds: Object.freeze([]),
  approvedEmployerIds: Object.freeze([]),
  candidateProfileId: null,
  isHr: false,
  canManageJobs: false,
})

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const DATE_ONLY_FIELDS = new Set(['birthDate', 'availableFrom', 'startDate', 'applyBy', 'endDate'])

function out(value, field) {
  if (value === undefined) return null
  if (value instanceof Date) return DATE_ONLY_FIELDS.has(field) ? toDateOnly(value) : value.toISOString()
  return value
}

/** Copy only the named fields, turning dates into ISO strings (date only columns into YYYY-MM-DD). */
function pick(row, fields) {
  const o = {}
  for (const f of fields) o[f] = out(row[f], f)
  return o
}

export const isAdminViewer = (viewer) => Boolean(viewer?.isAdmin || viewer?.isOwner)
/** HR rights (spec 0007 AC-1): admins, owners and active `hr` grants, always with a verified email. */
export const canManageJobs = (viewer) => Boolean(viewer?.canManageJobs || isAdminViewer(viewer))
const isMemberOf = (viewer, employerId) => Boolean(employerId && viewer?.employerIds?.includes(employerId))
const isApprovedMemberOf = (viewer, employerId) => Boolean(employerId && viewer?.approvedEmployerIds?.includes(employerId))

function tagOut(tag) {
  if (!tag) return null
  return tag.state ? { id: tag.id, slug: tag.slug, label: tag.label, state: tag.state } : { id: tag.id, slug: tag.slug, label: tag.label }
}

function tagsOfKind(links, kind) {
  return (links ?? []).map((l) => l.tag).filter((t) => t && (!kind || t.kind === kind)).map(tagOut)
}

const activeConsent = (user, purpose) => (user?.consents ?? []).some((c) => c.purpose === purpose && !c.withdrawnAt)
const activeGuardian = (user) => (user?.guardianConsents ?? []).find((g) => !g.withdrawnAt) ?? null
const erasurePending = (user) => Boolean(user?.erasureRequestedAt || user?.erasedAt)

/**
 * Matchable (AC-12): an active profile_processing consent, no erasure request, and the AC-4 age rule
 * still met today. Needs `user` with its `consents` and `guardianConsents` loaded; missing relations
 * count as "no consent" (deny by default).
 */
export function isMatchable(user, today = indiaToday()) {
  if (!user || erasurePending(user)) return false
  if (!activeConsent(user, 'profile_processing')) return false
  return meetsAgeRule({
    birthDate: user.birthDate,
    legacySeraUser: user.legacySeraUser,
    emailVerified: Boolean(user.emailVerifiedAt),
    guardianVerified: Boolean(activeGuardian(user)?.otpVerifiedAt),
    today,
  }).ok
}

/** Matchable and sharing with employers: the rule for every employer facing view of a candidate. */
export function isSharedWithEmployers(user, today = indiaToday()) {
  return isMatchable(user, today) && activeConsent(user, 'share_with_employers')
}

/** A candidate sees an application once they applied, or once YZI sent it to the employer (AC-12). */
export function isVisibleToCandidate(app) {
  return Boolean(app && (app.origin === 'applied' || app.candidateAppliedAt || app.submittedToEmployerAt))
}

// ---------------------------------------------------------------------------------------------
// Employers
// ---------------------------------------------------------------------------------------------

const EMPLOYER_MEMBER_FIELDS = [
  'id', 'name', 'maskedLabel', 'showName', 'industryTagId', 'cityTagId', 'size', 'website', 'gstin',
  'registeredAddress', 'contactName', 'contactPhone', 'approvalStatus', 'approvalReason', 'approvedAt',
  'version', 'createdAt', 'updatedAt',
]
const EMPLOYER_ADMIN_FIELDS = [...EMPLOYER_MEMBER_FIELDS, 'approvedById', 'ownerAdminId']

/** What a guest or candidate is told about an employer: the name only when show_name is true. */
export function employerDisplay(employer, maskedLabelOverride) {
  if (!employer) return { masked: true, label: 'A company' }
  if (employer.showName) {
    return {
      masked: false,
      name: employer.name,
      website: employer.website ?? null,
      size: employer.size ?? null,
      industry: tagOut(employer.industryTag),
      city: tagOut(employer.cityTag),
    }
  }
  return { masked: true, label: maskedLabelOverride || employer.maskedLabel || 'A company' }
}

export function projectEmployer(row, viewer) {
  if (!row) return null
  if (isAdminViewer(viewer)) {
    return { ...pick(row, EMPLOYER_ADMIN_FIELDS), industry: tagOut(row.industryTag), city: tagOut(row.cityTag) }
  }
  // A pending, rejected or suspended employer still sees its own record (and only that).
  if (isMemberOf(viewer, row.id)) {
    return { ...pick(row, EMPLOYER_MEMBER_FIELDS), industry: tagOut(row.industryTag), city: tagOut(row.cityTag) }
  }
  if (row.approvalStatus !== 'approved') return null
  return employerDisplay(row)
}

// ---------------------------------------------------------------------------------------------
// Opportunities
// ---------------------------------------------------------------------------------------------

const OPP_TEXT_FIELDS = ['title', 'description', 'responsibilities', 'qualifications', 'workHours', 'perks']
const OPP_PUBLIC_FIELDS = [
  'id', 'ref', 'experienceMinYears', 'workMode', 'openings', 'startDate', 'durationValue', 'durationUnit',
  'applyBy', 'publishedAt',
]
const OPP_PAY_FIELDS = ['payMinPaise', 'payMaxPaise', 'payUnit']
const OPP_MEMBER_FIELDS = [
  ...OPP_PUBLIC_FIELDS, 'slug', ...OPP_TEXT_FIELDS, ...OPP_PAY_FIELDS, 'payDisclosed', 'employerId',
  'engagementTypeTagId', 'cityTagId', 'maskedLabelOverride', 'status', 'statusReason', 'jdFileId', 'closedAt',
  'version', 'createdAt', 'updatedAt',
]
const OPP_ADMIN_FIELDS = [...OPP_MEMBER_FIELDS, 'createdById', 'ownerAdminId']
// Spec 0007 (YW-2): HR and admins also see the three switches, the two name columns and the import link.
// Spec 0011: HR and admins also see pinCode (never in public_jobs or non-HR answers).
const OPP_HR_FIELDS = [...OPP_ADMIN_FIELDS, 'active', 'visible', 'masked', 'companyName', 'maskedCompanyName', 'importRunId', 'pinCode']

/**
 * Who sees what of a job (spec 0007, AC-12 to AC-18):
 *   - HR, admins, owners: every field, the switches, the real name, `expired` worked out.
 *   - members of the job's approved employer: spec 0006's member view.
 *   - any other signed in person: a visible job in a public status with the real company name and no
 *     switch, status or employer id, plus `expired` and `canApply`; otherwise null (404).
 *   - guests: null. Guests read jobs only through the view public_jobs (server/db/publicJobs.js),
 *     which masks in the database (AC-16).
 */
export function projectOpportunity(row, viewer, { today = indiaToday() } = {}) {
  if (!row) return null
  const tags = {
    engagementType: tagOut(row.engagementTypeTag),
    city: tagOut(row.cityTag),
    skills: tagsOfKind(row.tags, 'skill'),
    extraCities: tagsOfKind(row.tags, 'city'),
  }
  if (canManageJobs(viewer)) {
    const employer = isAdminViewer(viewer)
      ? projectEmployer(row.employer, viewer)
      : row.employer
        ? { id: row.employer.id, name: row.employer.name, approvalStatus: row.employer.approvalStatus }
        : null
    return { ...pick(row, OPP_HR_FIELDS), ...tags, expired: isPublicJob(row) && isExpired(row, today), employer }
  }
  if (isApprovedMemberOf(viewer, row.employerId)) {
    return { ...pick(row, OPP_MEMBER_FIELDS), ...tags, employer: projectEmployer(row.employer, viewer) }
  }
  if (!viewer?.userId || !isPublicJob(row)) return null
  return {
    ...pick(row, OPP_PUBLIC_FIELDS),
    slug: row.slug,
    ...pick(row, OPP_TEXT_FIELDS),
    ...(row.payDisclosed ? pick(row, OPP_PAY_FIELDS) : {}),
    ...tags,
    company: row.companyName,
    expired: isExpired(row, today),
    canApply: canApplyTo(row, today),
  }
}

/** The short opportunity summary inside a candidate's own application (shown even after it closes). */
function opportunitySummaryForCandidate(row, today = indiaToday()) {
  if (!row) return null
  return {
    id: row.id,
    ref: row.ref,
    slug: row.slug,
    title: row.title,
    expired: !isPublicJob(row) || isExpired(row, today),
    listed: isPublicJob(row),
    engagementType: tagOut(row.engagementTypeTag),
    city: tagOut(row.cityTag),
    company: row.companyName,
  }
}

// ---------------------------------------------------------------------------------------------
// Users and candidate profiles
// ---------------------------------------------------------------------------------------------

export function projectUser(row, viewer) {
  if (!row) return null
  const base = {
    ...pick(row, ['id', 'email', 'phone', 'name', 'birthDate', 'legacySeraUser', 'erasureRequestedAt', 'createdAt']),
    emailVerified: Boolean(row.emailVerifiedAt),
  }
  if (isAdminViewer(viewer)) {
    return { ...base, ...pick(row, ['lastSignInAt', 'lastActiveAt', 'erasedAt']), hasGoogleSignIn: Boolean(row.googleSub) }
  }
  if (viewer?.userId && viewer.userId === row.id && !row.erasedAt) return base
  return null
}

const PROFILE_FIELDS = [
  'id', 'headline', 'about', 'workMode', 'pinCode', 'yearsExperience', 'expectedPayPaise', 'expectedPayUnit', 'resumeFileId',
  'availability', 'availableFrom', 'hoursPerWeek', 'availabilityUpdatedAt', 'noticePeriodDays', 'willingToRelocate',
  'hasTwoWheeler', 'hasDrivingLicence', 'linkedinUrl', 'portfolioUrl', 'showSeraReport', 'version', 'createdAt',
  'updatedAt',
]
// What an employer sees of a candidate on its own application. Never email, phone, birth date or
// résumé (AC-12). LinkedIn and expected pay are also held back in the pilot, since YZI handles the
// contact and the negotiation (spec 0006 call 12); add them here only on an owner's decision.
const PROFILE_EMPLOYER_FIELDS = [
  'id', 'headline', 'about', 'workMode', 'yearsExperience', 'availability', 'availableFrom', 'hoursPerWeek',
  'noticePeriodDays', 'willingToRelocate', 'hasTwoWheeler', 'hasDrivingLicence', 'portfolioUrl',
]
// What HR sees of an applicant's profile (spec 0008, AC-19; spec 0011 adds pinCode).
const PROFILE_HR_FIELDS = ['id', 'headline', 'workMode', 'pinCode', 'availability', 'availableFrom', 'hoursPerWeek', 'expectedPayPaise', 'expectedPayUnit']
// Employer browsing (feature 33): skills, experience, availability and city, nothing else.
const PROFILE_BROWSE_FIELDS = ['id', 'yearsExperience', 'availability', 'availableFrom', 'hoursPerWeek']

function profileTags(row) {
  return {
    skills: tagsOfKind(row.tags, 'skill'),
    engagementTypes: tagsOfKind(row.tags, 'engagement_type'),
    preferredCities: tagsOfKind(row.tags, 'city'),
    industries: tagsOfKind(row.tags, 'industry'),
  }
}

const seraReportShareable = (row) => Boolean(row.showSeraReport && row.user?.emailVerifiedAt)

/**
 * mode: 'own' | 'admin' | 'employer_application' | 'employer_browse'.
 * 'employer_application' does NOT check that this employer has a submitted application from the
 * candidate (a pure function cannot): use it only from projectApplication, or after that check, as
 * server/db/profiles.js getProfile does.
 * `row` needs `user` (with `consents` and `guardianConsents`), `cityTag`, and `tags` once slice 2 lands.
 * `assessmentScore` is the latest scored candidate assessment (slice 3), passed in by the caller.
 */
export function projectProfile(row, viewer, mode, { today = indiaToday(), assessmentScore = null } = {}) {
  if (!row) return null
  const user = row.user
  switch (mode) {
    case 'admin': {
      if (!isAdminViewer(viewer)) return null
      return {
        ...pick(row, [...PROFILE_FIELDS, 'userId']),
        city: tagOut(row.cityTag),
        ...profileTags(row),
        user: projectUser(user, viewer),
        matchable: isMatchable(user, today),
        sharedWithEmployers: isSharedWithEmployers(user, today),
        seraReportShareable: seraReportShareable(row),
        assessmentScore,
      }
    }
    case 'own': {
      if (!viewer?.userId || viewer.userId !== row.userId || erasurePending(user)) return null
      return {
        ...pick(row, PROFILE_FIELDS),
        city: tagOut(row.cityTag),
        ...profileTags(row),
        user: projectUser(user, viewer),
        seraReportShareable: seraReportShareable(row),
        assessmentScore,
      }
    }
    case 'employer_application': {
      if (!viewer?.approvedEmployerIds?.length || !isSharedWithEmployers(user, today)) return null
      return {
        ...pick(row, PROFILE_EMPLOYER_FIELDS),
        name: user?.name ?? '',
        city: tagOut(row.cityTag),
        ...profileTags(row),
        seraReportAvailable: seraReportShareable(row),
        assessmentScore,
      }
    }
    case 'hr_applicant': {
      // Spec 0008 AC-19: HR sees the profile of someone who applied to one of its jobs, only while the
      // candidate's current profile consent stands and no erasure is pending. Never birth date or about.
      if (!canManageJobs(viewer) || erasurePending(user) || !currentProfileConsent(user?.consents)) return null
      return {
        ...pick(row, PROFILE_HR_FIELDS),
        city: tagOut(row.cityTag),
        skills: tagsOfKind(row.tags, 'skill'),
        engagementTypes: tagsOfKind(row.tags, 'engagement_type'),
        hasResume: Boolean(row.resumeFileId),
      }
    }
    case 'employer_browse': {
      if (!viewer?.approvedEmployerIds?.length || !isSharedWithEmployers(user, today)) return null
      return { ...pick(row, PROFILE_BROWSE_FIELDS), city: tagOut(row.cityTag), skills: tagsOfKind(row.tags, 'skill') }
    }
    default:
      return null
  }
}

// ---------------------------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------------------------

const APP_ADMIN_FIELDS = [
  'id', 'opportunityId', 'candidateProfileId', 'origin', 'status', 'statusReason', 'candidateAppliedAt',
  'submittedToEmployerAt', 'interviewAt', 'note', 'matchReason', 'createdById', 'ownerAdminId', 'version',
  'createdAt', 'updatedAt',
]
const APP_CANDIDATE_FIELDS = [
  'id', 'origin', 'status', 'candidateAppliedAt', 'submittedToEmployerAt', 'interviewAt', 'note', 'version',
  'createdAt', 'updatedAt',
]
const APP_EMPLOYER_FIELDS = ['id', 'status', 'submittedToEmployerAt', 'interviewAt', 'note', 'createdAt']

/** `row` needs `opportunity` (with employer and tags) and `candidateProfile` (with user, consents). */
export function projectApplication(row, viewer, { today = indiaToday(), assessmentScore = null } = {}) {
  if (!row) return null
  const opp = row.opportunity
  const profile = row.candidateProfile
  if (isAdminViewer(viewer)) {
    return {
      ...pick(row, APP_ADMIN_FIELDS),
      opportunity: projectOpportunity(opp, viewer, { today }),
      candidate: projectProfile(profile, viewer, 'admin', { today, assessmentScore }),
    }
  }
  if (opp && isApprovedMemberOf(viewer, opp.employerId)) {
    if (!row.submittedToEmployerAt) return null
    const candidate = projectProfile(profile, viewer, 'employer_application', { today, assessmentScore })
    if (!candidate) return null
    return {
      ...pick(row, APP_EMPLOYER_FIELDS),
      opportunity: { id: opp.id, ref: opp.ref, title: opp.title },
      candidate,
    }
  }
  if (
    viewer?.candidateProfileId &&
    viewer.candidateProfileId === row.candidateProfileId &&
    !erasurePending(profile?.user) &&
    isVisibleToCandidate(row)
  ) {
    return { ...pick(row, APP_CANDIDATE_FIELDS), opportunity: opportunitySummaryForCandidate(opp, today) }
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// Engagements, assessments, files (tables land in slices 3 and 4; the rules are fixed now)
// ---------------------------------------------------------------------------------------------

const ENG_ADMIN_FIELDS = [
  'id', 'applicationId', 'status', 'statusReason', 'paymentStatus', 'agreedPayPaise', 'agreedPayUnit', 'startDate',
  'endDate', 'ownerAdminId', 'version', 'createdAt', 'updatedAt',
]
const ENG_PARTY_FIELDS = ['id', 'status', 'startDate', 'endDate', 'createdAt']

/** `row` needs `application` with its `opportunity` (employer) and `candidateProfile` (user, consents). */
export function projectEngagement(row, viewer, { today = indiaToday() } = {}) {
  if (!row) return null
  const app = row.application
  if (isAdminViewer(viewer)) return pick(row, ENG_ADMIN_FIELDS)
  if (app?.opportunity && isApprovedMemberOf(viewer, app.opportunity.employerId)) {
    const candidate = projectProfile(app.candidateProfile, viewer, 'employer_application', { today })
    return candidate ? { ...pick(row, ENG_PARTY_FIELDS), opportunity: { id: app.opportunity.id, ref: app.opportunity.ref, title: app.opportunity.title }, candidate } : null
  }
  if (viewer?.candidateProfileId && app?.candidateProfileId === viewer.candidateProfileId && !erasurePending(app.candidateProfile?.user)) {
    return { ...pick(row, ENG_PARTY_FIELDS), opportunity: opportunitySummaryForCandidate(app.opportunity, today) }
  }
  return null
}

const ASSESSMENT_FULL_FIELDS = [
  'id', 'kind', 'employerId', 'questionSetVersion', 'questions', 'answers', 'score', 'tips', 'status', 'scoredAt',
  'createdAt',
]

/**
 * Own and admin views carry answers and tips. mode 'score' (an employer looking at a candidate it may
 * see) carries the score only, and only for a scored attempt.
 */
export function projectAssessment(row, viewer, mode) {
  if (!row) return null
  if (mode === 'score') return row.status === 'scored' ? { score: row.score, scoredAt: out(row.scoredAt, 'scoredAt') } : null
  if (isAdminViewer(viewer)) return { ...pick(row, ASSESSMENT_FULL_FIELDS), userId: row.userId, aiModel: row.aiModel ?? null }
  if (viewer?.userId && viewer.userId === row.userId) return pick(row, ASSESSMENT_FULL_FIELDS)
  return null
}

/** File metadata only: the R2 key never leaves the server (routes sign a URL from the row instead). */
export function projectFile(row, viewer) {
  if (!row) return null
  const meta = pick(row, ['id', 'kind', 'contentType', 'sizeBytes', 'createdAt'])
  if (isAdminViewer(viewer)) return { ...meta, ...pick(row, ['uploadedById', 'deletedAt']) }
  if (viewer?.userId && viewer.userId === row.uploadedById && !row.deletedAt) return meta
  return null
}
