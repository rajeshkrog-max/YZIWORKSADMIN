// The owner report (spec 0020, AC-14): which stored records break a field rule. Admins and owners only.
import { dataCheck } from '../db/dataCheck.js'
import { MINUTE, adminOnly, limiter } from './guards.js'

const reads = limiter(10, MINUTE)

export const DATA_CHECK_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/hr/data-check',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await dataCheck(ctx.prisma, ctx.viewer))
    },
  },
]
