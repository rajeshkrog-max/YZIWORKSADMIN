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
      ctx.send(200, await paymentRecords(orders, async (id) => (await ctx.payments.getSession(id))?.status ?? null))
    },
  },
]
