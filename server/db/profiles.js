// Candidate profiles (spec 0006, AC-4, AC-12). Slice 1: the minimal profile made at a first application
// and the read. The full save (saveProfile, setAvailability) comes with slice 2 and feature 22.
import { indiaToday, meetsAgeRule } from '../../netlify/lib/marketplace/age.js'
import { projectProfile } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logCreate } from './activity.js'
import { forbidden, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { CANDIDATE_USER_INCLUDE, PROFILE_INCLUDE } from './includes.js'
import { emailProven } from './seraLink.js'
import { inTransaction } from './shared.js'

/** AC-4 for a user row loaded with CANDIDATE_USER_INCLUDE, with `email_verified_at` as the only email proof. */
export function userMeetsAgeRule(user, today = indiaToday()) {
  const guardian = (user.guardianConsents ?? []).find((g) => !g.withdrawnAt)
  return meetsAgeRule({
    birthDate: user.birthDate,
    legacySeraUser: user.legacySeraUser,
    emailVerified: Boolean(user.emailVerifiedAt),
    guardianVerified: Boolean(guardian?.otpVerifiedAt),
    today,
  }).ok
}

/**
 * AC-4 with the full proof of call 21: for a legacy Sera user with no birth date and no verified email,
 * a Sera session of that email signed in with Google also proves it. Sera is read only in that one case.
 * `listSessions` is injectable for tests.
 */
export async function userMeetsAgeRuleNow(user, { today = indiaToday(), listSessions } = {}) {
  if (userMeetsAgeRule(user, today)) return true
  const needsSeraProof = user.legacySeraUser && !user.birthDate && !user.emailVerifiedAt
  return needsSeraProof ? emailProven(user, listSessions ? { listSessions } : {}) : false
}

/**
 * The viewer's profile, made empty if they have none yet. Saved only when the age rule holds
 * (422 age_rule otherwise, nothing written). Pass a transaction to join it.
 */
export async function ensureMinimalProfile(prisma, viewer, { today = indiaToday(), listSessions } = {}) {
  if (!viewer?.userId) throw forbidden()
  return inTransaction(prisma, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: viewer.userId }, include: { ...CANDIDATE_USER_INCLUDE, candidateProfile: true } })
    if (!user || user.erasedAt) throw notFound()
    if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
    if (user.candidateProfile) return user.candidateProfile
    if (!(await userMeetsAgeRuleNow(user, { today, listSessions }))) throw unprocessable('age_rule')
    const profile = await tx.candidateProfile.create({ data: { userId: user.id } })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'candidate_profile', entityId: profile.id })
    return profile
  }).catch((err) => {
    // Two first applications at once: the second finds the profile the first made.
    if (isUniqueViolation(err) && typeof prisma.$transaction === 'function') {
      return prisma.candidateProfile.findUniqueOrThrow({ where: { userId: viewer.userId } })
    }
    throw err
  })
}

/**
 * mode: 'own' | 'admin' | 'employer_application' | 'employer_browse'. 404 when the viewer may not see it.
 *
 * 'employer_application' (AC-12): an employer sees a candidate's application details only through an
 * application to one of its own opportunities that YZI has submitted to it. The projection cannot know
 * that link, so it is checked here first; without it the answer is 404, as for any row not visible.
 */
export async function getProfile(prisma, viewer, profileId, mode, { today = indiaToday() } = {}) {
  const id = String(profileId)
  if (mode === 'employer_application') {
    const employerIds = [...(viewer?.approvedEmployerIds ?? [])]
    const link = employerIds.length
      ? await prisma.application.findFirst({
          where: { candidateProfileId: id, submittedToEmployerAt: { not: null }, opportunity: { employerId: { in: employerIds } } },
          select: { id: true },
        })
      : null
    if (!link) throw notFound()
  }
  const row = await prisma.candidateProfile.findUnique({ where: { id }, include: PROFILE_INCLUDE })
  const view = projectProfile(row, viewer, mode, { today })
  if (!view) throw notFound()
  return view
}
