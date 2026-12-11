// The one place that changes a status (spec 0006, "State transitions", AC-9, AC-10, AC-11, call 20).
//
// changeStatus runs in one transaction: load the row, check the viewer may see it (404 otherwise),
// check the version (409), ask the transition map (422), apply the side effects table, update with the
// version check, write the log rows, and run the employer suspension cascade. Any failure, the log write
// included, rolls the whole change back.
//
// Races (call 20): a move to `open` reads its employer with SELECT ... FOR SHARE, and the suspension
// cascade updates the employer row before it looks for open opportunities, so an open move and a
// suspension cannot both commit.
//
// Engagements move here too (spec 0012); their payment status has its own map in engagements.js.
import { checkTransition } from '../../netlify/lib/marketplace/transitions.js'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { canManageJobs, isAdminViewer, projectApplication, projectEmployer, projectEngagement, projectOpportunity } from '../../netlify/lib/marketplace/projections.js'
import { SYSTEM_ACTOR, actorOf, logChanges } from './activity.js'
import { MarketplaceError, StaleVersionError, invalid, notFound } from './errors.js'
import { APPLICATION_INCLUDE, EMPLOYER_INCLUDE, OPPORTUNITY_INCLUDE } from './includes.js'
import { inTransaction, requireVersion, scalarsOf, textOrNull } from './shared.js'
import { updateVersioned } from './versioned.js'
import { ENGAGEMENT_INCLUDE } from './engagements.js'

export const ENTITIES = {
  employer: { model: 'employer', field: 'approvalStatus', reasonField: 'approvalReason', include: EMPLOYER_INCLUDE, project: projectEmployer },
  opportunity: { model: 'opportunity', field: 'status', reasonField: 'statusReason', include: OPPORTUNITY_INCLUDE, project: projectOpportunity },
  application: { model: 'application', field: 'status', reasonField: 'statusReason', include: APPLICATION_INCLUDE, project: projectApplication },
  engagement: { model: 'engagement', field: 'status', reasonField: 'statusReason', include: ENGAGEMENT_INCLUDE, project: projectEngagement },
}

export const SUSPENSION_REASON = 'employer_suspended'

/** Which column of the map this viewer acts as for this row: admin, employer, candidate or guest. */
function actorKindFor(entity, row, viewer) {
  if (viewer?.system) return 'system'
  if (isAdminViewer(viewer)) return 'admin'
  // Spec 0009: HR manages jobs, so it moves job status as an admin does (no override; the route never sends one).
  if (entity === 'opportunity' && canManageJobs(viewer)) return 'admin'
  if (entity === 'employer' && viewer?.employerIds?.includes(row.id)) return 'employer'
  if (entity === 'opportunity' && viewer?.approvedEmployerIds?.includes(row.employerId)) return 'employer'
  if (entity === 'application') {
    if (viewer?.approvedEmployerIds?.includes(row.opportunity?.employerId)) return 'employer'
    if (viewer?.candidateProfileId && viewer.candidateProfileId === row.candidateProfileId) return 'candidate'
  }
  return 'guest'
}

/** The employer's approval status, read under a share lock that holds until the transaction ends. */
async function lockEmployerApproval(tx, employerId) {
  const rows = await tx.$queryRaw`SELECT approval_status::text AS approval_status FROM employers WHERE id = ${employerId}::uuid FOR SHARE`
  return rows[0]?.approval_status ?? null
}

function sideEffects(entity, to, row, viewer, input, now) {
  const data = {}
  if (entity === 'opportunity') {
    if (to === 'open') {
      if (!row.publishedAt) data.publishedAt = now
      data.closedAt = null
      // Spec 0009 AC-10: reopening a filled or paused job makes it live again (filled switched Active off).
      if (row.status === 'filled' || row.status === 'paused') data.active = true
    }
    if (to === 'filled' || to === 'closed') {
      data.closedAt = now
      // Spec 0007 call 3: filled or closed always means Active off.
      data.active = false
    }
  }
  if (entity === 'application') {
    if (to === 'submitted_to_employer' && !row.submittedToEmployerAt) data.submittedToEmployerAt = now
    if (to === 'interviewing') {
      const at = input?.interviewAt ? new Date(input.interviewAt) : null
      if (!at || Number.isNaN(at.getTime())) throw invalid('interview_at')
      data.interviewAt = at
    }
  }
  if (entity === 'employer' && to === 'approved') {
    data.approvedById = viewer?.userId ?? null
    data.approvedAt = now
  }
  return data
}

/**
 * Move one record to `to`. Returns the updated row with the relations its projection needs.
 * Errors: 404 not visible, 422 invalid_transition / reason_required / invalid, 409 stale_version.
 */
export async function changeStatus(prisma, viewer, { entity, id, version, to, reason, override = false, input = {} }, { today = indiaToday() } = {}) {
  const cfg = ENTITIES[entity]
  if (!cfg) throw notFound()
  const v = requireVersion(version)
  const why = textOrNull(reason)

  return inTransaction(prisma, async (tx) => {
    const row = await tx[cfg.model].findUnique({ where: { id: String(id) }, include: cfg.include })
    if (!row || (!viewer?.system && !cfg.project(row, viewer, { today }))) throw notFound()
    if (row.version !== v) throw new StaleVersionError()

    const actorKind = actorKindFor(entity, row, viewer)
    // A selected application cannot be withdrawn while a placement that is not cancelled exists (AC-6).
    const hasActiveEngagement = entity === 'application' && (await tx.engagement.count({ where: { applicationId: row.id, status: { not: 'cancelled' } } })) > 0
    const context = { reason: why, override: Boolean(override), hasActiveEngagement }
    if (entity === 'opportunity' && to === 'open') context.employerApproval = await lockEmployerApproval(tx, row.employerId)

    const from = row[cfg.field]
    const check = checkTransition(entity, from, to, actorKind, context)
    if (!check.ok) throw new MarketplaceError(422, { error: check.error })

    const now = new Date()
    const data = { [cfg.field]: to, [cfg.reasonField]: why, ...sideEffects(entity, to, row, viewer, input, now) }
    const before = scalarsOf(row)
    const after = await updateVersioned(tx, cfg.model, { id: row.id, version: v, data })
    await logChanges(tx, {
      actor: actorOf(viewer),
      entityType: entity,
      entityId: row.id,
      before,
      after,
      reason: why,
      action: check.overridden ? 'status_overridden' : 'status_changed',
      statusField: cfg.field,
    })

    if (entity === 'employer' && (to === 'suspended' || to === 'rejected')) await pauseOpenOpportunities(tx, row.id)

    return tx[cfg.model].findUnique({ where: { id: row.id }, include: cfg.include })
  })
}

/**
 * AC-11: every `open` opportunity of this employer moves to `paused` (reason employer_suspended), in the
 * caller's transaction, each move versioned and logged as the system. Approving the employer again
 * reopens nothing.
 */
export async function pauseOpenOpportunities(tx, employerId) {
  const open = await tx.opportunity.findMany({ where: { employerId, status: 'open' } })
  for (const opp of open) {
    const check = checkTransition('opportunity', 'open', 'paused', 'system')
    if (!check.ok) continue
    const after = await updateVersioned(tx, 'opportunity', {
      id: opp.id,
      version: opp.version,
      data: { status: 'paused', statusReason: SUSPENSION_REASON },
    })
    await logChanges(tx, {
      actor: SYSTEM_ACTOR,
      entityType: 'opportunity',
      entityId: opp.id,
      before: opp,
      after,
      reason: SUSPENSION_REASON,
      action: 'status_changed',
      statusField: 'status',
    })
  }
  return open.length
}
