// A business's team (spec 0014). Signed in; the owner of the business adds and removes people, any member reads.
import { inviteBusinessMember, listBusinessTeam, removeBusinessMember } from '../db/businessTeam.js'
import { HOUR, MINUTE, UUID, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'
import { marketplaceEmailDomain } from '../fieldRules.js'

const reads = limiter(120, MINUTE)
const writes = limiter(30, HOUR)

export const BUSINESS_TEAM_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/me/business/team',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await listBusinessTeam(ctx.prisma, ctx.viewer))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/me/business/team',
    async handler(ctx) {
      signedIn(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      // Spec 0020 (AC-7): an invited email must be able to receive mail (a DNS fault lets it through).
      await marketplaceEmailDomain(ctx.env, typeof body.email === 'string' ? body.email.trim().toLowerCase() : '')
      ctx.send(201, await inviteBusinessMember(ctx.prisma, ctx.viewer, { email: body.email }))
    },
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/api/marketplace/me/business/team/${UUID}$`),
    async handler(ctx) {
      signedIn(ctx)
      writes(ctx.viewer.userId)
      ctx.send(200, await removeBusinessMember(ctx.prisma, ctx.viewer, { userId: ctx.params[0] }))
    },
  },
]
