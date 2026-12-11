// A business browsing people who chose to share their profile (spec 0012 call 11) and asking YZI for an
// intro. The business sees skills, experience, city, availability and the check score only: never a
// name, contact, résumé or free text. Who is browsable is decided by isSharedWithEmployers (projections.js).
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { AVAILABILITY_OPTIONS } from '../../netlify/lib/marketplace/availability.js'
import { projectProfile } from '../../netlify/lib/marketplace/projections.js'
import { latestScores } from './assessments.js'
import { DEMO_BLOCKED } from '../../netlify/lib/marketplace/demoAccounts.js'
import { MarketplaceError, forbidden, invalid, unprocessable } from './errors.js'
import { PROFILE_INCLUDE } from './includes.js'
import { requestIntro } from './applications.js'
import { pageArgs } from './shared.js'

const approved = (viewer) => {
  if (!viewer?.approvedEmployerIds?.length) throw forbidden()
}
const slug = (v) => (typeof v === 'string' && /^[a-z0-9_-]{1,60}$/.test(v) ? v : null)

export async function browseTalent(prisma, viewer, { skill, city, availability, cursor } = {}, { today = indiaToday() } = {}) {
  approved(viewer)
  if (availability && !AVAILABILITY_OPTIONS.some(([v]) => v === availability)) throw invalid('availability')
  if (skill && !slug(skill)) throw invalid('skill')
  if (city && !slug(city)) throw invalid('city')
  const args = pageArgs({ cursor, limit: 20 })
  const where = {
    user: {
      erasedAt: null,
      erasureRequestedAt: null,
      consents: { some: { purpose: 'share_with_employers', withdrawnAt: null } },
    },
    ...(availability ? { availability } : {}),
    ...(city ? { cityTag: { slug: city } } : {}),
    ...(skill ? { tags: { some: { tag: { kind: 'skill', slug: skill } } } } : {}),
  }
  const rows = await prisma.candidateProfile.findMany({ where, include: PROFILE_INCLUDE, ...args })
  const scores = await latestScores(prisma, rows.map((r) => r.userId))
  const items = rows
    .map((r) => {
      const view = projectProfile(r, viewer, 'employer_browse', { today })
      return view ? { ...view, assessmentScore: scores.get(r.userId) ?? null } : null
    })
    .filter(Boolean)
  return { items, nextCursor: rows.length === args.take ? rows[rows.length - 1].id : null }
}

/** The business asks YZI to introduce this person for one of its live requirements. */
export async function askForIntro(prisma, viewer, { opportunityId, candidateProfileId }) {
  if (viewer?.isDemo) throw new MarketplaceError(403, DEMO_BLOCKED)
  approved(viewer)
  const opp = await prisma.opportunity.findUnique({ where: { id: String(opportunityId ?? '') }, select: { employerId: true, status: true } })
  if (opp && viewer.approvedEmployerIds.includes(opp.employerId) && ['rejected', 'closed', 'filled'].includes(opp.status)) throw unprocessable('requirement_not_active')
  const app = await requestIntro(prisma, viewer, { opportunityId, candidateProfileId })
  return { id: app.id, status: app.status }
}
