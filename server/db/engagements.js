// Placements and their payment status (spec 0006 slice 4, spec 0012 calls 15 and 16). Admins and owners
// only; HR moves applicants, not money. An engagement is made from a `selected` application, never any
// other, even with an override. Payment status is tracked by hand here: no payment is taken or sent.
// Candidates and approved employers read their own engagements through projectEngagement (status and
// dates only: never payment, pay terms or notes).
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { checkCreate, checkTransition } from '../../netlify/lib/marketplace/transitions.js'
import { isAdminViewer, projectEngagement } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { MarketplaceError, conflictNamed, forbidden, invalid, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { OPPORTUNITY_INCLUDE, PROFILE_INCLUDE } from './includes.js'
import { dateColumn, inTransaction, pageArgs, pageResult, requireVersion, scalarsOf, textOrNull } from './shared.js'
import { updateVersioned } from './versioned.js'
import { engagementForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const isoDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null)

const PAY_UNITS = ['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift']
const ENGAGEMENT_STATUSES = ['assigned', 'accepted', 'in_progress', 'completed', 'cancelled']
const PAYMENT_STATUSES = ['not_due', 'due', 'paid', 'waived', 'disputed']

export const ENGAGEMENT_INCLUDE = {
  application: { include: { opportunity: { include: OPPORTUNITY_INCLUDE }, candidateProfile: { include: PROFILE_INCLUDE } } },
}

const requireAdmin = (viewer) => {
  if (!isAdminViewer(viewer)) throw forbidden()
}

const dayOf = (v) => (v ? new Date(v).toISOString().slice(0, 10) : null)

/** What an admin sees of one engagement: its facts, the job and the person's name. */
export function adminView(row) {
  const app = row.application
  const base = projectEngagement(row, { isAdmin: true, userId: 'admin' })
  return {
    ...base,
    startDate: dayOf(base.startDate),
    endDate: dayOf(base.endDate),
    job: app?.opportunity ? { ref: app.opportunity.ref, title: app.opportunity.title, company: app.opportunity.employer?.name ?? '' } : null,
    candidate: app?.candidateProfile ? { profileId: app.candidateProfile.id, name: app.candidateProfile.user?.name ?? '' } : null,
  }
}

export async function createEngagement(prisma, viewer, { applicationId }) {
  requireAdmin(viewer)
  try {
    return await inTransaction(prisma, async (tx) => {
      const app = await tx.application.findUnique({ where: { id: String(applicationId ?? '') }, include: { opportunity: true } })
      if (!app) throw notFound()
      const check = checkCreate('engagement', 'assigned', 'admin', { applicationStatus: app.status })
      if (!check.ok) throw unprocessable(check.error)
      const opp = app.opportunity
      const row = await tx.engagement.create({
        data: {
          applicationId: app.id,
          ownerAdminId: viewer.userId,
          // Defaults from the job; the admin edits them next (spec 0006, side effects).
          ...(opp.payMinPaise != null && opp.payUnit ? { agreedPayPaise: opp.payMinPaise, agreedPayUnit: opp.payUnit } : {}),
          startDate: opp.startDate ?? null,
        },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'engagement', entityId: row.id })
      return adminView(await tx.engagement.findUnique({ where: { id: row.id }, include: ENGAGEMENT_INCLUDE }))
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw conflictNamed('engagement_exists')
    throw err
  }
}

export async function updateEngagement(prisma, viewer, { id, version, data: input }) {
  requireAdmin(viewer)
  const v = requireVersion(version)
  const data = {}
  if (Object.hasOwn(input ?? {}, 'agreedPayPaise')) {
    const n = input.agreedPayPaise
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 2_147_483_647)) throw invalid('agreed_pay_paise')
    data.agreedPayPaise = n
  }
  if (Object.hasOwn(input ?? {}, 'agreedPayUnit')) {
    if (input.agreedPayUnit !== null && !PAY_UNITS.includes(input.agreedPayUnit)) throw invalid('agreed_pay_unit')
    data.agreedPayUnit = input.agreedPayUnit
  }
  if ((data.agreedPayPaise === null) !== (data.agreedPayUnit === null) && 'agreedPayPaise' in data && 'agreedPayUnit' in data) throw invalid('agreed_pay_unit')
  if (Object.hasOwn(input ?? {}, 'startDate')) data.startDate = dateColumn(input.startDate, 'start_date')
  if (Object.hasOwn(input ?? {}, 'endDate')) data.endDate = dateColumn(input.endDate, 'end_date')
  if (data.startDate && data.endDate && data.endDate < data.startDate) throw invalid('end_date')
  return inTransaction(prisma, async (tx) => {
    const row = await tx.engagement.findUnique({ where: { id: String(id) } })
    if (!row) throw notFound()
    if (['completed', 'cancelled'].includes(row.status)) throw unprocessable('engagement_closed')
    // Spec 0020 (AC-10 to AC-12): agreed pay and dates; stored values sent back unchanged still pass.
    marketplaceFields(engagementForm, input, { before: { agreedPayPaise: row.agreedPayPaise, startDate: isoDay(row.startDate), endDate: isoDay(row.endDate) } })
    const next = { ...row, ...data }
    if ((next.agreedPayPaise === null) !== (next.agreedPayUnit === null)) throw invalid('agreed_pay_unit')
    if (next.startDate && next.endDate && next.endDate < next.startDate) throw invalid('end_date')
    const after = await updateVersioned(tx, 'engagement', { id: row.id, version: v, data })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'engagement', entityId: row.id, before: scalarsOf(row), after: scalarsOf(after) })
    return adminView(await tx.engagement.findUnique({ where: { id: row.id }, include: ENGAGEMENT_INCLUDE }))
  })
}

/** Payment status moves on its own map (admin only); paid → disputed needs a reason. */
export async function setPaymentStatus(prisma, viewer, { id, version, to, reason, override = false }) {
  requireAdmin(viewer)
  const v = requireVersion(version)
  if (!PAYMENT_STATUSES.includes(to)) throw invalid('to')
  const why = textOrNull(reason)
  return inTransaction(prisma, async (tx) => {
    const row = await tx.engagement.findUnique({ where: { id: String(id) } })
    if (!row) throw notFound()
    const check = checkTransition('payment', row.paymentStatus, to, 'admin', { reason: why, override: Boolean(override) })
    if (!check.ok) throw new MarketplaceError(422, { error: check.error })
    const after = await updateVersioned(tx, 'engagement', { id: row.id, version: v, data: { paymentStatus: to } })
    await logChanges(tx, {
      actor: actorOf(viewer),
      entityType: 'engagement',
      entityId: row.id,
      before: scalarsOf(row),
      after: scalarsOf(after),
      reason: why,
      action: check.overridden ? 'status_overridden' : 'status_changed',
      statusField: 'paymentStatus',
    })
    return adminView(await tx.engagement.findUnique({ where: { id: row.id }, include: ENGAGEMENT_INCLUDE }))
  })
}

export async function getEngagementForAdmin(prisma, viewer, id) {
  requireAdmin(viewer)
  const row = await prisma.engagement.findUnique({ where: { id: String(id) }, include: ENGAGEMENT_INCLUDE })
  if (!row) throw notFound()
  return adminView(row)
}

export async function listEngagements(prisma, viewer, { status, paymentStatus, cursor } = {}) {
  requireAdmin(viewer)
  if (status && !ENGAGEMENT_STATUSES.includes(status)) throw invalid('status')
  if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) throw invalid('payment_status')
  const args = pageArgs({ cursor })
  const rows = await prisma.engagement.findMany({
    where: { ...(status ? { status } : {}), ...(paymentStatus ? { paymentStatus } : {}) },
    include: ENGAGEMENT_INCLUDE,
    ...args,
  })
  return pageResult(rows, rows.map(adminView), args.take)
}

/** A candidate's or an approved business's own engagements: status and dates only. */
export async function listOwnEngagements(prisma, viewer, { today = indiaToday() } = {}) {
  let where
  if (viewer?.approvedEmployerIds?.length) where = { application: { opportunity: { employerId: { in: [...viewer.approvedEmployerIds] } } } }
  else if (viewer?.candidateProfileId) where = { application: { candidateProfileId: viewer.candidateProfileId } }
  else return { items: [] }
  const rows = await prisma.engagement.findMany({ where, include: ENGAGEMENT_INCLUDE, orderBy: { id: 'desc' }, take: 50 })
  return { items: rows.map((r) => projectEngagement(r, viewer, { today })).filter(Boolean) }
}
