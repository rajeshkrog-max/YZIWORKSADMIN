// Usage numbers for admins and owners (scope 38, spec 0012 call 19).
import { usageCounts } from '../db/usage.js'
import { MINUTE, adminOnly, limiter } from './guards.js'

const reads = limiter(60, MINUTE)

export const USAGE_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/hr/usage',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await usageCounts(ctx.prisma, ctx.viewer, { days: Number(ctx.url.searchParams.get('days') || 30) }))
    },
  },
]
