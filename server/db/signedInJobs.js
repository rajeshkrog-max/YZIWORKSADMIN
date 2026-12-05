// The board for signed in people (spec 0007 AC-17, spec 0008 AC-3, AC-4, AC-14 to AC-16). The view
// public_jobs still decides which jobs and in what order; this file may add a match on the real company
// name (verified accounts only) and loads the real rows for the page, projected for the viewer.
import { sqltag as sql } from '@prisma/client/runtime/client'
import { jobFromProjection } from '../../netlify/lib/marketplace/jobShape.js'
import { projectOpportunity } from '../../netlify/lib/marketplace/projections.js'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { MarketplaceError } from './errors.js'
import { OPPORTUNITY_INCLUDE } from './includes.js'
import { OWN_USER_INCLUDE, readinessOf } from './candidateProfile.js'
import { listPublicJobs } from './publicJobs.js'

/** Real company names count in keyword search for every signed in person (spec 0010 AC-5); guests search the masked columns. */
function companyMatchFor(viewer) {
  // Spec 0010 AC-5 (amends 0008 AC-4): every signed in person sees real company names (0007 AC-17), so may search them.
  if (!viewer?.userId) return null
  return (pattern) => sql`pj."id" IN (SELECT o."id" FROM "opportunities" o WHERE o."company_name" ILIKE ${pattern} ESCAPE '\\')`
}

/**
 * What "jobs for me" needs (AC-14, AC-15). → { state, missing, match? }
 * state: 'ok' (match set), 'incomplete' (profile not ready), 'consent_withdrawn' (they turned it off).
 */
export async function matchContextFor(prisma, viewer, opts = {}) {
  const user = await prisma.user.findUnique({ where: { id: viewer.userId }, include: OWN_USER_INCLUDE })
  if (!user) return { state: 'incomplete', missing: [] }
  const { ready, missing } = await readinessOf(user, opts)
  if (!ready) {
    const withdrew = missing.includes('consent') && (await prisma.consent.count({ where: { userId: user.id, purpose: 'profile_processing', withdrawnAt: { not: null } } })) > 0
    const stillHas = (user.consents ?? []).some((c) => c.purpose === 'profile_processing' && !c.withdrawnAt)
    return { state: withdrew && !stillHas ? 'consent_withdrawn' : 'incomplete', missing }
  }
  const p = user.candidateProfile
  const tagIds = (kind) => p.tags.filter((t) => t.tag?.kind === kind && t.tag.active).map((t) => t.tag.id)
  const applied = await prisma.application.findMany({
    where: { candidateProfileId: p.id, status: { not: 'withdrawn' } },
    select: { opportunityId: true },
  })
  return {
    state: 'ok',
    missing: [],
    match: {
      typeIds: tagIds('engagement_type'),
      skillIds: tagIds('skill'),
      cityTagId: p.cityTagId,
      workMode: p.workMode,
      excludeIds: applied.map((a) => a.opportunityId),
    },
  }
}

/** One page for a signed in person: ids and order from the view, text from the real rows. */
export async function listForSignedIn(prisma, viewer, { cursor, limit, today = indiaToday(), filters = null, match = null } = {}) {
  const page = await listPublicJobs(prisma, { cursor, limit, today, filters, match, companyMatch: companyMatchFor(viewer) })
  if (!page.items.length) return page
  const rows = await prisma.opportunity.findMany({ where: { ref: { in: page.items.map((i) => i.ref) } }, include: OPPORTUNITY_INCLUDE })
  const byRef = new Map(rows.map((r) => [r.ref, r]))
  const items = page.items
    .map((i) => {
      const view = projectOpportunity(byRef.get(i.ref), viewer, { today })
      if (!view) return null
      const job = jobFromProjection(view)
      return i.matchReason ? { ...job, matchReason: i.matchReason } : job
    })
    .filter(Boolean)
  return { items, nextCursor: page.nextCursor }
}

/** An unknown or inactive slug in the filters answers 400 naming the filter (AC-6). */
export async function assertFilterSlugs(prisma, f) {
  const wanted = [
    ...(f.type ? [['type', 'engagement_type', f.type]] : []),
    ...(f.city ? [['city', 'city', f.city]] : []),
    ...(f.skills ?? []).map((s) => ['skill', 'skill', s]),
  ]
  if (!wanted.length) return
  const rows = await prisma.tag.findMany({
    where: { active: true, OR: wanted.map(([, kind, slug]) => ({ kind, slug })) },
    select: { kind: true, slug: true },
  })
  const have = new Set(rows.map((r) => `${r.kind}:${r.slug}`))
  const bad = wanted.find(([, kind, slug]) => !have.has(`${kind}:${slug}`))
  if (bad) throw new MarketplaceError(400, { error: 'invalid', field: bad[0] })
}
