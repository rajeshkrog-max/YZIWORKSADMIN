// Matching and shortlisting for admins and owners (spec 0012 call 14, scope 35 and 34's availability filter).
// Rules, not AI (netlify/lib/marketplace/shortlist.js). Only people who are matchable are ever ranked, and
// opening the list writes a `viewed` row for the job, because it shows names.
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { isStale } from '../../netlify/lib/marketplace/availability.js'
import { isAdminViewer, isMatchable } from '../../netlify/lib/marketplace/projections.js'
import { scorePerson } from '../../netlify/lib/marketplace/shortlist.js'
import { actorOf, logView } from './activity.js'
import { latestScores } from './assessments.js'
import { forbidden, invalid, notFound } from './errors.js'
import { PROFILE_INCLUDE } from './includes.js'
import { pageArgs } from './shared.js'

const POOL = 500 // the most recently updated profiles considered for one job; plenty at today's size
const SHOW = 30

const requireAdmin = (viewer) => {
  if (!isAdminViewer(viewer)) throw forbidden()
}

const tagIds = (profile, kind) => profile.tags.filter((t) => t.tag?.kind === kind && t.tag.active).map((t) => t.tag.id)
const labelMap = (profile, kind) => Object.fromEntries(profile.tags.filter((t) => t.tag?.kind === kind).map((t) => [t.tag.id, t.tag.label]))

const consentWhere = { user: { erasedAt: null, erasureRequestedAt: null, consents: { some: { purpose: 'profile_processing', withdrawnAt: null } } } }

export async function rankPeopleForJob(prisma, viewer, { ref }, { today = indiaToday(), now = new Date() } = {}) {
  requireAdmin(viewer)
  const n = Number(ref)
  if (!Number.isInteger(n)) throw invalid('ref')
  const job = await prisma.opportunity.findUnique({ where: { ref: n }, include: { tags: { include: { tag: true } }, employer: { select: { name: true } } } })
  if (!job) throw notFound()
  await logView(prisma, { actor: actorOf(viewer), entityType: 'opportunity', entityId: job.id, field: 'matching' })

  const applied = new Set((await prisma.application.findMany({ where: { opportunityId: job.id }, select: { candidateProfileId: true } })).map((a) => a.candidateProfileId))
  const profiles = await prisma.candidateProfile.findMany({ where: consentWhere, include: PROFILE_INCLUDE, orderBy: { updatedAt: 'desc' }, take: POOL })
  const scores = await latestScores(prisma, profiles.map((p) => p.userId))
  const jobIn = {
    workMode: job.workMode,
    cityTagId: job.cityTagId,
    engagementTypeTagId: job.engagementTypeTagId,
    skillTagIds: job.tags.filter((t) => t.tag.kind === 'skill').map((t) => t.tag.id),
    startDate: job.startDate,
  }
  const items = []
  for (const p of profiles) {
    if (applied.has(p.id) || !p.workMode || !isMatchable(p.user, today)) continue
    const r = scorePerson(
      jobIn,
      {
        workMode: p.workMode,
        cityTagId: p.cityTagId,
        typeTagIds: tagIds(p, 'engagement_type'),
        skillTagIds: tagIds(p, 'skill'),
        availability: p.availability,
        availableFrom: p.availableFrom,
        availabilityUpdatedAt: p.availabilityUpdatedAt,
        assessmentScore: scores.get(p.userId) ?? null,
        labels: { city: p.cityTag?.label, types: labelMap(p, 'engagement_type'), skills: labelMap(p, 'skill') },
      },
      { now },
    )
    if (!r.include) continue
    items.push({ profileId: p.id, name: p.user.name || 'No name', city: p.cityTag?.label ?? null, availability: p.availability, score: r.score, reasons: r.reasons })
  }
  items.sort((a, b) => b.score - a.score)
  return { job: { id: job.id, ref: job.ref, title: job.title, company: job.employer?.name ?? '', status: job.status }, items: items.slice(0, SHOW), considered: items.length }
}

/** Candidates for the admin people view, with the availability filter and freshness (scope 34). */
export async function listPeople(prisma, viewer, { availability, stale, cursor } = {}, { now = new Date(), today = indiaToday() } = {}) {
  requireAdmin(viewer)
  if (availability && !['available_now', 'available_from', 'not_available'].includes(availability)) throw invalid('availability')
  const args = pageArgs({ cursor, limit: 50 })
  const rows = await prisma.candidateProfile.findMany({ where: { ...consentWhere, ...(availability ? { availability } : {}) }, include: PROFILE_INCLUDE, ...args })
  const scores = await latestScores(prisma, rows.map((r) => r.userId))
  let items = rows
    .filter((p) => isMatchable(p.user, today))
    .map((p) => ({
      profileId: p.id,
      name: p.user.name || 'No name',
      city: p.cityTag?.label ?? null,
      availability: p.availability,
      availableFrom: p.availableFrom ? p.availableFrom.toISOString().slice(0, 10) : null,
      availabilityUpdatedAt: p.availabilityUpdatedAt.toISOString(),
      stale: isStale(p.availabilityUpdatedAt, now),
      assessmentScore: scores.get(p.userId) ?? null,
      shared: p.user.consents.some((c) => c.purpose === 'share_with_employers' && !c.withdrawnAt),
    }))
  if (stale === true || stale === '1') items = items.filter((i) => i.stale)
  return { items, nextCursor: rows.length === args.take ? rows[rows.length - 1].id : null }
}

/** Introductions: rows the candidate never applied to (an admin's suggestion or a business's request). */
export async function listIntroductions(prisma, viewer, { cursor } = {}) {
  requireAdmin(viewer)
  const args = pageArgs({ cursor })
  const rows = await prisma.application.findMany({
    where: { candidateAppliedAt: null, origin: { in: ['admin_suggested', 'employer_requested'] } },
    include: { opportunity: { select: { ref: true, title: true, companyName: true } }, candidateProfile: { select: { user: { select: { name: true } } } } },
    ...args,
  })
  return {
    items: rows.map((r) => ({
      applicationId: r.id,
      origin: r.origin,
      status: r.status,
      version: r.version,
      matchReason: r.matchReason,
      name: r.candidateProfile?.user?.name || 'No name',
      job: { ref: r.opportunity.ref, title: r.opportunity.title, company: r.opportunity.companyName },
      createdAt: r.createdAt.toISOString(),
    })),
    nextCursor: rows.length === args.take ? rows[rows.length - 1].id : null,
  }
}
