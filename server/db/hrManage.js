// HR job management (spec 0009, AC-10 to AC-13): status moves with reasons, a job's history, the list of
// applications across jobs, and the Needs attention counts. Reads use existing tables and the activity log.
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { cleanLine } from '../../netlify/lib/marketplace/names.js'
import { canManageJobs, projectOpportunity, projectProfile } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logView } from './activity.js'
import { MarketplaceError, forbidden, notFound } from './errors.js'
import { OPPORTUNITY_INCLUDE } from './includes.js'
import { changeStatus } from './status.js'

const PAGE = 20
const DISCARD_REASON = 'Discarded draft'
const STATUSES = ['submitted', 'rejected', 'draft', 'open', 'paused', 'filled', 'closed']
const APP_STATUSES = ['applied', 'shortlisted', 'submitted_to_employer', 'interviewing', 'selected', 'rejected', 'withdrawn']

function requireHr(viewer) {
  if (!canManageJobs(viewer)) throw forbidden()
}

async function jobByRef(db, ref) {
  const n = Number(ref)
  if (!Number.isInteger(n) || n < 1001 || n > 2_147_483_647) throw notFound()
  const row = await db.opportunity.findUnique({ where: { ref: n }, include: { employer: { select: { approvalStatus: true } } } })
  if (!row) throw notFound()
  return row
}

/**
 * Move a job (AC-8, AC-10). Only `version`, `to` and `reason` are taken: no admin override. Closing needs a
 * reason (a draft discard gets a fixed one); an unapproved employer blocks Publish and Reopen.
 */
export async function changeJobStatus(prisma, viewer, { ref, version, to, reason }, { today = indiaToday() } = {}) {
  requireHr(viewer)
  if (!STATUSES.includes(to)) throw new MarketplaceError(422, { error: 'invalid', field: 'to' })
  const job = await jobByRef(prisma, ref)
  let why = cleanLine(reason ?? '')
  if (why.length > 500) throw new MarketplaceError(422, { error: 'invalid', field: 'reason' })
  if (to === 'closed') {
    if (job.status === 'draft') why = DISCARD_REASON
    else if (why.length < 2) throw new MarketplaceError(422, { error: 'reason_required' })
  }
  if (to === 'rejected' && why.length < 2) throw new MarketplaceError(422, { error: 'reason_required' })
  if (to === 'open' && job.employer?.approvalStatus !== 'approved') {
    throw new MarketplaceError(422, { error: 'employer_not_approved', message: 'This employer is pending or suspended.' })
  }
  const row = await changeStatus(prisma, viewer, { entity: 'opportunity', id: job.id, version, to, reason: why || null }, { today })
  const full = await prisma.opportunity.findUnique({ where: { id: row.id }, include: OPPORTUNITY_INCLUDE })
  return projectOpportunity(full, viewer, { today })
}

// History (AC-11) ---------------------------------------------------------------------------------

// The log stores column names (activity.js toColumnName), so these are snake_case.
const PAISE = new Set(['pay_min_paise', 'pay_max_paise'])
const TAG_FIELDS = new Set(['engagement_type_tag_id', 'city_tag_id'])
const ID_FIELDS = new Set(['jd_file_id', 'import_run_id', 'created_by_id', 'owner_admin_id'])
// Written by a status move next to its status row, which already carries the reason and the time.
const STATUS_SIDE_FIELDS = ['status_reason', 'closed_at', 'published_at']
const cut = (v) => (typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : v)

/** One job's changes, newest first, 20 a page, ids and paise made readable. */
export async function jobHistory(prisma, viewer, { ref, cursor } = {}) {
  requireHr(viewer)
  const job = await jobByRef(prisma, ref)
  const rows = await prisma.activityLog.findMany({
    where: {
      entityType: 'opportunity',
      entityId: job.id,
      action: { notIn: ['viewed', 'ai_draft'] },
      // `notIn` alone would also drop rows with no field (created), so keep those explicitly.
      OR: [{ field: null }, { field: { notIn: STATUS_SIDE_FIELDS } }],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE,
    ...(cursor ? { cursor: { id: String(cursor) }, skip: 1 } : {}),
    include: { actor: { select: { name: true, email: true } } },
  })
  const ids = new Set()
  for (const r of rows) {
    if (!TAG_FIELDS.has(r.field) && r.field !== 'employer_id' && r.field !== 'skill_tag_ids') continue
    for (const v of [r.oldValue, r.newValue].flat()) if (typeof v === 'string') ids.add(v)
  }
  const [tags, employers] = await Promise.all([
    prisma.tag.findMany({ where: { id: { in: [...ids] } }, select: { id: true, label: true } }),
    prisma.employer.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }),
  ])
  const names = new Map([...tags.map((t) => [t.id, t.label]), ...employers.map((e) => [e.id, e.name])])
  const readable = (field, v) => {
    if (v == null) return null
    if (field === 'skill_tag_ids' && Array.isArray(v)) return v.map((id) => names.get(id) ?? 'Removed').sort().join(', ') || null
    if (PAISE.has(field) && typeof v === 'number') return `₹${Math.round(v / 100).toLocaleString('en-IN')}`
    if ((TAG_FIELDS.has(field) || field === 'employer_id') && typeof v === 'string') return names.get(v) ?? 'Removed'
    if (ID_FIELDS.has(field)) return v ? 'Set' : null
    return cut(v)
  }
  return {
    items: rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      actor: r.actor ? r.actor.name || r.actor.email : 'System',
      action: r.action,
      field: r.field,
      oldValue: readable(r.field, r.oldValue),
      newValue: readable(r.field, r.newValue),
      reason: r.reason,
    })),
    nextCursor: rows.length === PAGE ? rows[rows.length - 1].id : null,
  }
}

// Applications across jobs (AC-12) -------------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** India midnight of a YYYY-MM-DD day as a UTC instant. */
const indiaStart = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 330 * 60 * 1000)
const bad = (field) => new MarketplaceError(400, { error: 'invalid', field })

function applicationWhere({ status, ref, from, to, q, stale }) {
  const where = { candidateAppliedAt: { not: null } }
  if (status) {
    if (!APP_STATUSES.includes(status)) throw bad('status')
    where.status = status
  }
  if (ref) {
    const n = Number(ref)
    if (!Number.isInteger(n)) throw bad('ref')
    where.opportunity = { ref: n }
  }
  if (from || to) {
    if ((from && !DAY.test(from)) || (to && !DAY.test(to))) throw bad(from && !DAY.test(from) ? 'from' : 'to')
    where.candidateAppliedAt = {
      not: null,
      ...(from ? { gte: indiaStart(from) } : {}),
      ...(to ? { lt: new Date(indiaStart(to).getTime() + 24 * 3600 * 1000) } : {}),
    }
  }
  if (q != null && q !== '') {
    const term = cleanLine(q)
    if (term.length < 2 || term.length > 100) throw bad('q')
    where.candidateProfile = {
      user: { erasedAt: null, OR: [{ name: { contains: term, mode: 'insensitive' } }, { email: { contains: term, mode: 'insensitive' } }] },
    }
  }
  if (stale === '1' || stale === true) {
    // AC-13: still Applied 72 hours on, on a job that is open or paused, the person not erased.
    where.status = 'applied'
    where.candidateAppliedAt = { not: null, lte: new Date(Date.now() - 72 * 3600 * 1000) }
    where.opportunity = { ...(where.opportunity ?? {}), status: { in: ['open', 'paused'] } }
    where.candidateProfile = { ...(where.candidateProfile ?? {}), user: { ...(where.candidateProfile?.user ?? {}), erasedAt: null } }
  }
  return where
}

/** Rows without contact details; email, phone and profile come only when a row is opened (logged). */
export async function listApplicationsForHr(prisma, viewer, params = {}) {
  requireHr(viewer)
  const where = applicationWhere(params)
  const rows = await prisma.application.findMany({
    where,
    orderBy: [{ candidateAppliedAt: 'desc' }, { id: 'desc' }],
    take: PAGE,
    ...(params.cursor ? { cursor: { id: String(params.cursor) }, skip: 1 } : {}),
    include: { opportunity: { select: { ref: true, title: true } }, candidateProfile: { select: { user: { select: { name: true, erasedAt: true } } } } },
  })
  return {
    items: rows.map((r) => ({
      applicationId: r.id,
      name: r.candidateProfile?.user?.erasedAt ? 'Erased user' : r.candidateProfile?.user?.name || 'No name',
      status: r.status,
      appliedAt: r.candidateAppliedAt,
      job: { ref: r.opportunity.ref, title: r.opportunity.title },
    })),
    nextCursor: rows.length === PAGE ? rows[rows.length - 1].id : null,
  }
}

/** One application opened from the list: the spec 0008 applicant card, logged as a view of private data. */
export async function getApplicationForHr(prisma, viewer, id) {
  requireHr(viewer)
  const r = await prisma.application.findUnique({
    where: { id: String(id) },
    include: {
      opportunity: { select: { ref: true, title: true } },
      candidateProfile: { include: { user: { include: { consents: { where: { withdrawnAt: null } } } }, cityTag: true, tags: { include: { tag: true } } } },
    },
  })
  if (!r || !r.candidateAppliedAt) throw notFound()
  await logView(prisma, { actor: actorOf(viewer), entityType: 'application', entityId: r.id, field: 'email,phone,profile' })
  const u = r.candidateProfile?.user
  return {
    applicationId: r.id,
    name: u?.erasedAt ? 'Erased user' : u?.name ?? '',
    email: u?.erasedAt ? null : u?.email ?? null,
    phone: u?.erasedAt ? null : u?.phone ?? null,
    note: r.note ?? null,
    appliedAt: r.candidateAppliedAt.toISOString(),
    status: r.status,
    statusReason: r.statusReason ?? null,
    interviewAt: r.interviewAt ?? null,
    version: r.version,
    profile: projectProfile(r.candidateProfile, viewer, 'hr_applicant'),
    job: r.opportunity,
  }
}

// Needs attention (AC-13) ----------------------------------------------------------------------------

export async function attentionCounts(prisma, viewer, { today = indiaToday() } = {}) {
  requireHr(viewer)
  const [staleApplied, oldDrafts, pastApplyBy, fromBusinesses] = await Promise.all([
    prisma.application.count({ where: applicationWhere({ stale: '1' }) }),
    prisma.opportunity.count({ where: { status: 'draft', updatedAt: { lte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } } }),
    prisma.opportunity.count({ where: { status: 'open', applyBy: { lt: new Date(`${today}T00:00:00Z`) } } }),
    prisma.opportunity.count({ where: { status: 'submitted' } }),
  ])
  return { staleApplied, oldDrafts, pastApplyBy, fromBusinesses }
}
