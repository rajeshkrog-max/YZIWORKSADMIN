// Applications (spec 0006, AC-5, AC-12). One row per (opportunity, candidate profile) whatever its origin,
// kept by the unique index applications_opportunity_id_candidate_profile_id_key.
//
// apply():
//   - a row the candidate can see → 409 conflict with its id, or 409 not_eligible (no id) when it is their
//     own `rejected` or `withdrawn` row;
//   - hidden or not public → 404; expired (Active off, paused, filled, closed, past apply_by) → 403 not_open
//     (spec 0007 AC-19, which replaced spec 0006's 422);
//   - a row they cannot see (an admin suggestion or an employer request) becomes their application:
//     candidate_applied_at is set, a hidden `rejected` or `withdrawn` row reopens as `applied` (moved by
//     the system on their behalf, logged); a hidden `shortlisted` row stays `shortlisted`. No error.
//     A hidden row must behave like no row at all, so its status is never revealed.
//   - otherwise a new `applied` row, after the minimal profile and the AC-4 age rule.
// Two applies at once: the loser hits the unique index, and is run once more, so it ends as a clean 409.
import { checkCreate, checkTransition } from '../../netlify/lib/marketplace/transitions.js'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { isExpired, isPublicJob } from '../../netlify/lib/marketplace/jobVisibility.js'
import {
  isAdminViewer,
  isSharedWithEmployers,
  isVisibleToCandidate,
  projectApplication,
  projectOpportunity,
} from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { DEMO_BLOCKED } from '../../netlify/lib/marketplace/demoAccounts.js'
import { MarketplaceError, conflict, conflictNamed, forbidden, invalid, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { APPLICATION_INCLUDE, CANDIDATE_USER_INCLUDE, OPPORTUNITY_INCLUDE, PROFILE_INCLUDE } from './includes.js'
import { ensureMinimalProfile, userMeetsAgeRuleNow } from './profiles.js'
import { inTransaction, pageArgs, pageResult, textOrNull } from './shared.js'
import { updateVersioned } from './versioned.js'
import { assertReady } from './candidateProfile.js'

const MAX_TEXT = 2000
const MAX_NOTE = 1000
const HIDDEN_ROW_REASON = 'candidate_applied'

function cleanText(value, field, max = MAX_TEXT) {
  const s = textOrNull(value)
  if (s && s.length > max) throw invalid(field)
  return s
}

function refNumber(ref) {
  const n = Number(ref)
  if (!Number.isInteger(n) || n < 1001 || n > 2_147_483_647) throw notFound()
  return n
}

const pairKey = (opportunityId, candidateProfileId) => ({ opportunityId_candidateProfileId: { opportunityId, candidateProfileId } })

/** Run `work` once more if it lost a race on a unique index. */
async function retryOnceOnConflict(work) {
  try {
    return await work()
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
    return work()
  }
}

/**
 * Apply to a job (spec 0006 AC-5, spec 0007 AC-19, spec 0008 AC-13). `ref` (or `opportunityId`) names the job.
 * Checks in this order: hidden or unknown 404; expired 403 not_open; already applied (a row they can see)
 * 409; under 18 422 age_rule; profile not ready 422 profile_required with `missing`. The body carries only
 * an optional note: name, birth date and consent now come from the profile (spec 0008 replaced 0007 AC-20).
 */
export async function apply(prisma, viewer, { opportunityId, ref, note }, { today = indiaToday(), listSessions } = {}) {
  if (!viewer?.userId) throw forbidden()
  if (viewer.isDemo) throw new MarketplaceError(403, DEMO_BLOCKED)
  const cleanNote = cleanText(note, 'note', MAX_NOTE)

  return retryOnceOnConflict(() =>
    inTransaction(prisma, async (tx) => {
      const where = ref != null ? { ref: refNumber(ref) } : { id: String(opportunityId ?? '') }
      const opp = await tx.opportunity.findUnique({ where, select: { id: true, status: true, applyBy: true, visible: true, active: true } })
      if (!opp || !isPublicJob(opp)) throw notFound()
      if (isExpired(opp, today)) throw new MarketplaceError(403, { error: 'not_open' })
      const user = await tx.user.findUnique({ where: { id: viewer.userId }, include: { ...CANDIDATE_USER_INCLUDE, candidateProfile: true } })
      if (!user || user.erasedAt) throw notFound()
      if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
      const existing = user.candidateProfile ? await tx.application.findUnique({ where: pairKey(opp.id, user.candidateProfile.id) }) : null
      if (existing && isVisibleToCandidate(existing)) {
        if (existing.status === 'rejected' || existing.status === 'withdrawn') throw conflictNamed('not_eligible')
        throw conflict({ applicationId: existing.id })
      }

      if (user.birthDate && !(await userMeetsAgeRuleNow(user, { today, listSessions }))) throw unprocessable('age_rule')
      await assertReady(tx, user.id, { today, listSessions })

      const now = new Date()
      if (existing) {
        const data = { candidateAppliedAt: now, ...(cleanNote ? { note: cleanNote } : {}) }
        let action = 'updated'
        let reason = null
        if (existing.status === 'rejected' || existing.status === 'withdrawn') {
          const check = checkTransition('application', existing.status, 'applied', 'system', { hiddenRow: true })
          if (!check.ok) throw unprocessable(check.error)
          data.status = 'applied'
          data.statusReason = null
          action = 'status_changed'
          reason = HIDDEN_ROW_REASON
        }
        const after = await updateVersioned(tx, 'application', { id: existing.id, version: existing.version, data })
        // The system acts on the candidate's behalf: the candidate is the actor id, the kind is system.
        await logChanges(tx, {
          actor: { id: viewer.userId, kind: 'system' },
          entityType: 'application',
          entityId: existing.id,
          before: existing,
          after,
          reason,
          action,
          statusField: 'status',
        })
        return tx.application.findUnique({ where: { id: existing.id }, include: APPLICATION_INCLUDE })
      }

      const check = checkCreate('application', 'applied', 'candidate', { origin: 'applied' })
      if (!check.ok) throw unprocessable(check.error)
      const profile = user.candidateProfile ?? (await ensureMinimalProfile(tx, viewer, { today, listSessions }))
      const created = await tx.application.create({
        data: {
          opportunityId: opp.id,
          candidateProfileId: profile.id,
          origin: 'applied',
          status: 'applied',
          candidateAppliedAt: now,
          note: cleanNote,
          createdById: viewer.userId,
        },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'application', entityId: created.id })
      return tx.application.findUnique({ where: { id: created.id }, include: APPLICATION_INCLUDE })
    }),
  )
}

/** Has the viewer applied to this job (an application they made, not withdrawn)? For the job page (AC-20). */
export async function hasApplied(prisma, viewer, opportunityId) {
  if (!viewer?.candidateProfileId) return false
  const row = await prisma.application.findUnique({
    where: pairKey(String(opportunityId), viewer.candidateProfileId),
    select: { candidateAppliedAt: true, status: true },
  })
  return Boolean(row?.candidateAppliedAt && row.status !== 'withdrawn')
}

/** An admin puts a candidate forward for an opportunity: `shortlisted`, hidden from the candidate. */
export async function suggest(prisma, viewer, { opportunityId, candidateProfileId, matchReason }) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const reason = cleanText(matchReason, 'match_reason')
  const check = checkCreate('application', 'shortlisted', 'admin', { origin: 'admin_suggested' })
  if (!check.ok) throw unprocessable(check.error)
  try {
    return await inTransaction(prisma, async (tx) => {
      const opp = await tx.opportunity.findUnique({ where: { id: String(opportunityId ?? '') }, select: { id: true } })
      const profile = await tx.candidateProfile.findUnique({ where: { id: String(candidateProfileId ?? '') }, include: { user: true } })
      if (!opp || !profile || profile.user.erasureRequestedAt || profile.user.erasedAt) throw notFound()
      const created = await tx.application.create({
        data: {
          opportunityId: opp.id,
          candidateProfileId: profile.id,
          origin: 'admin_suggested',
          status: 'shortlisted',
          matchReason: reason,
          createdById: viewer.userId,
        },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'application', entityId: created.id })
      return tx.application.findUnique({ where: { id: created.id }, include: APPLICATION_INCLUDE })
    })
  } catch (err) {
    if (!isUniqueViolation(err)) throw err
    // Admins may see every row, so the id comes back (looked up after the failed transaction).
    const row = await prisma.application.findUnique({
      where: pairKey(String(opportunityId), String(candidateProfileId)),
      select: { id: true },
    })
    throw conflict(row ? { applicationId: row.id } : {})
  }
}

/**
 * An approved employer asks YZI for an intro to a candidate it may browse, against one of its own
 * opportunities (call 17). The row starts `shortlisted`, origin employer_requested.
 */
export async function requestIntro(prisma, viewer, { opportunityId, candidateProfileId }, { today = indiaToday() } = {}) {
  if (!viewer?.userId) throw forbidden()
  try {
    return await inTransaction(prisma, async (tx) => {
      const opp = await tx.opportunity.findUnique({ where: { id: String(opportunityId ?? '') }, include: { employer: { select: { approvalStatus: true } } } })
      if (!opp || !viewer.approvedEmployerIds?.includes(opp.employerId)) throw notFound()
      const check = checkCreate('application', 'shortlisted', 'employer', { origin: 'employer_requested', employerApproval: opp.employer.approvalStatus })
      if (!check.ok) throw unprocessable(check.error)
      const profile = await tx.candidateProfile.findUnique({ where: { id: String(candidateProfileId ?? '') }, include: PROFILE_INCLUDE })
      if (!profile || !isSharedWithEmployers(profile.user, today)) throw notFound()
      const created = await tx.application.create({
        data: {
          opportunityId: opp.id,
          candidateProfileId: profile.id,
          origin: 'employer_requested',
          status: 'shortlisted',
          createdById: viewer.userId,
        },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'application', entityId: created.id })
      return created
    })
  } catch (err) {
    // The employer may not see a hidden row, so no id comes back.
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

/** Admins: every application on the opportunity. Its approved employer: the ones AC-12 allows. */
export async function listForOpportunity(prisma, viewer, { opportunityId, cursor, limit, today = indiaToday() } = {}) {
  const opp = await prisma.opportunity.findUnique({ where: { id: String(opportunityId ?? '') }, include: OPPORTUNITY_INCLUDE })
  if (!opp) throw notFound()
  const admin = isAdminViewer(viewer)
  if (!admin && !viewer?.approvedEmployerIds?.includes(opp.employerId)) throw notFound()
  if (!projectOpportunity(opp, viewer, { today })) throw notFound()
  const args = pageArgs({ cursor, limit })
  const rows = await prisma.application.findMany({
    where: { opportunityId: opp.id, ...(admin ? {} : { submittedToEmployerAt: { not: null } }) },
    include: APPLICATION_INCLUDE,
    ...args,
  })
  return pageResult(rows, rows.map((r) => projectApplication(r, viewer, { today })), args.take)
}

/** The candidate's own visible applications, newest first. */
export async function listOwn(prisma, viewer, { cursor, limit, today = indiaToday() } = {}) {
  if (!viewer?.candidateProfileId) return { items: [], nextCursor: null }
  const args = pageArgs({ cursor, limit })
  const rows = await prisma.application.findMany({
    where: {
      candidateProfileId: viewer.candidateProfileId,
      OR: [{ origin: 'applied' }, { candidateAppliedAt: { not: null } }, { submittedToEmployerAt: { not: null } }],
    },
    include: APPLICATION_INCLUDE,
    ...args,
  })
  return pageResult(rows, rows.map((r) => projectApplication(r, viewer, { today })), args.take)
}

/** One application for the viewer, or 404. */
export async function getApplication(prisma, viewer, id, { today = indiaToday() } = {}) {
  const row = await prisma.application.findUnique({ where: { id: String(id) }, include: APPLICATION_INCLUDE })
  const view = projectApplication(row, viewer, { today })
  if (!view) throw notFound()
  return view
}
