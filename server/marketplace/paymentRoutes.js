// Sera Interview payments for admins and owners (scope feature 27). Read only. The orders live in the
// Sera file store, handed in as `ctx.payments`. The router has already refused anyone without HR rights;
// this route also refuses HR people who are not admins, because it shows payment contact details.
import { createRateLimiter } from './deps.js'
import { MarketplaceError } from '../db/errors.js'
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { paymentRecords } from '../../netlify/lib/seraPayment/records.js'

const reads = createRateLimiter({ windowMs: 60 * 1000, max: 30 })

export const PAYMENT_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/hr/payments',
    async handler(ctx) {
      if (!isAdminViewer(ctx.viewer)) throw new MarketplaceError(403, { error: 'forbidden' })
      if (!reads.hit(ctx.viewer.userId).allowed) {
        throw new MarketplaceError(429, { error: 'rate_limited', message: 'Too many requests. Please wait a little and try again.' })
      }
      if (!ctx.payments) throw new MarketplaceError(503, { error: 'payments_unavailable', message: 'Payment records are not available right now.' })
      const orders = await ctx.payments.listOrders()
      // Full names come from the marketplace account for that email; otherwise the first name on the Sera session.
      // A lookup that fails only leaves the name out: the payments list still loads.
      const names = new Map()
      try {
        const emails = [...new Set(orders.map((o) => String(o.email ?? '').toLowerCase()).filter(Boolean))]
        const users = emails.length ? await ctx.prisma.user.findMany({ where: { email: { in: emails } }, select: { email: true, name: true } }) : []
        for (const u of users) if (u.name) names.set(String(u.email).toLowerCase(), u.name)
      } catch {
        /* names are optional */
      }
      const nameOf = async (o) => {
        const known = names.get(String(o.email ?? '').toLowerCase())
        if (known) return known
        const sessionId = o.usedBySessionId ?? o.sessionId
        return sessionId ? ((await ctx.payments.getSession(sessionId))?.firstName ?? null) : null
      }
      ctx.send(200, await paymentRecords(orders, async (id) => (await ctx.payments.getSession(id))?.status ?? null, { nameOf }))
    },
  },
]
