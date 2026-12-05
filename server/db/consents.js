// Consents (spec 0006, AC-13). One active consent per (user, purpose) (partial unique
// consents_one_active); withdrawing sets withdrawn_at, granting again adds a new row, so the trail stays.
// Guardian consents (grantGuardian, markGuardianVerified) come with slice 2 and feature 21, which owns
// the wording, the policy versions and the parent's OTP.
import { actorOf, logChanges, logCreate } from './activity.js'
import { conflict, forbidden, invalid, isUniqueViolation, notFound } from './errors.js'
import { inTransaction, textOrNull } from './shared.js'

export const CONSENT_PURPOSES = ['profile_processing', 'share_with_employers', 'marketing']

function check(viewer, purpose) {
  if (!viewer?.userId) throw forbidden()
  if (!CONSENT_PURPOSES.includes(purpose)) throw invalid('purpose')
}

export async function grantConsent(prisma, viewer, { purpose, policyVersion }) {
  check(viewer, purpose)
  const version = textOrNull(policyVersion)
  if (!version) throw invalid('policy_version')
  try {
    return await inTransaction(prisma, async (tx) => {
      const row = await tx.consent.create({ data: { userId: viewer.userId, purpose, policyVersion: version } })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'consent', entityId: row.id })
      return row
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

export async function withdrawConsent(prisma, viewer, { purpose }) {
  check(viewer, purpose)
  return inTransaction(prisma, async (tx) => {
    const before = await tx.consent.findFirst({ where: { userId: viewer.userId, purpose, withdrawnAt: null } })
    if (!before) throw notFound()
    const after = await tx.consent.update({ where: { id: before.id }, data: { withdrawnAt: new Date() } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'consent', entityId: before.id, before, after })
    return after
  })
}

/** The viewer's active consents. */
export async function listOwnConsents(prisma, viewer) {
  if (!viewer?.userId) throw forbidden()
  return prisma.consent.findMany({ where: { userId: viewer.userId, withdrawnAt: null }, orderBy: { grantedAt: 'asc' } })
}
