// A business browses shared profiles and asks for an intro (scope 33, spec 0012 call 11).
import { askForIntro, browseTalent } from '../db/talent.js'
import { MarketplaceError } from '../db/errors.js'
import { HOUR, MINUTE, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'

const reads = limiter(120, MINUTE)
const intros = limiter(20, HOUR)

// Off until the owner approves wording that tells people businesses can browse them (the current share
// consent says "employers it matches me with"). Set MARKETPLACE_TALENT_BROWSE=1 to open it.
export const talentBrowseOpen = () => process.env.MARKETPLACE_TALENT_BROWSE === '1'

export const TALENT_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/me/talent',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      if (!talentBrowseOpen()) return ctx.send(200, { items: [], nextCursor: null, comingSoon: true })
      const p = ctx.url.searchParams
      ctx.send(200, await browseTalent(ctx.prisma, ctx.viewer, { skill: p.get('skill') || undefined, city: p.get('city') || undefined, availability: p.get('availability') || undefined, cursor: p.get('cursor') || undefined }))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/me/talent/intro',
    async handler(ctx) {
      signedIn(ctx)
      intros(ctx.viewer.userId)
      if (!talentBrowseOpen()) throw new MarketplaceError(403, { error: 'talent_browse_off', message: 'Finding people opens soon.' })
      const body = await readJson(ctx.req)
      ctx.send(201, { intro: await askForIntro(ctx.prisma, ctx.viewer, { opportunityId: body.opportunityId, candidateProfileId: body.candidateProfileId }) })
    },
  },
]
