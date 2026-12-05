// HR moves an applicant along (spec 0008, AC-18). Only rows the candidate applied to; only the moves the
// HR menu offers (hrMoves); the version must match; every move is logged with the HR actor.
import { checkTransition, TRANSITIONS } from '../../netlify/lib/marketplace/transitions.js'
import { hrMoves } from '../../netlify/lib/marketplace/matchRules.js'
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges } from './activity.js'
import { MarketplaceError, forbidden, invalid, notFound } from './errors.js'
import { inTransaction, requireVersion, textOrNull } from './shared.js'
import { updateVersioned } from './versioned.js'

const MAX_REASON = 500

export async function setApplicationStatus(prisma, viewer, { id, version, status, reason, interviewAt }) {
  if (!canManageJobs(viewer)) throw forbidden()
  const v = requireVersion(version)
  const why = textOrNull(reason)
  if (why && why.length > MAX_REASON) throw invalid('reason')
  // Spec 0010 AC-6 (amends 0008 AC-18): Interviewing needs the interview date and time (spec 0006 interview_at).
  let when = null
  if (status === 'interviewing') {
    when = interviewAt ? new Date(interviewAt) : null
    if (!when || Number.isNaN(when.getTime())) throw invalid('interview_at')
  }
  return inTransaction(prisma, async (tx) => {
    const before = await tx.application.findUnique({ where: { id: String(id) } })
    // Rows the candidate never applied to (an admin suggestion, an employer request) are not HR's to move here.
    if (!before || !before.candidateAppliedAt) throw notFound()
    if (!hrMoves(TRANSITIONS, before.status).includes(status)) throw new MarketplaceError(422, { error: 'transition_not_allowed' })
    const check = checkTransition('application', before.status, status, 'admin', { reason: why })
    if (!check.ok) throw new MarketplaceError(422, { error: 'transition_not_allowed' })
    const after = await updateVersioned(tx, 'application', {
      id: before.id,
      version: v,
      data: { status, statusReason: status === 'rejected' ? why : null, ...(when ? { interviewAt: when } : {}) },
    })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'application', entityId: before.id, before, after, action: 'status_changed', statusField: 'status', reason: why })
    return { id: after.id, status: after.status, version: after.version, statusReason: after.statusReason, interviewAt: after.interviewAt }
  })
}
