// Browser notifications for admins and owners (spec 0012, alerts). Subscribing needs a signed in admin or owner;
// the notifications themselves go out from server/push.js when something needs a person (see notifyAdmins).
import { MarketplaceError } from '../db/errors.js'
import { addDevice, devicesOf, pushEnabled, pushPublicKey, removeDevice, sendPush } from '../push.js'
import { MINUTE, adminOnly, limiter } from './guards.js'
import { readJson } from './http.js'

const reads = limiter(60, MINUTE)
const writes = limiter(20, MINUTE)
const tests = limiter(3, MINUTE)

export const ALERT_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/hr/alerts',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, { enabled: pushEnabled(), publicKey: pushPublicKey(), devices: devicesOf(ctx.viewer.userId) })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/alerts/subscribe',
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      if (!pushEnabled()) throw new MarketplaceError(503, { error: 'alerts_not_set_up', message: 'Alerts are not switched on for this server yet.' })
      const body = await readJson(ctx.req)
      if (!addDevice(ctx.viewer.userId, body.subscription, body.label)) throw new MarketplaceError(422, { error: 'bad_subscription', message: 'This browser could not be added. Please try another one.' })
      ctx.send(201, { devices: devicesOf(ctx.viewer.userId) })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/alerts/unsubscribe',
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      removeDevice(ctx.viewer.userId, String(body.endpoint ?? ''))
      ctx.send(200, { devices: devicesOf(ctx.viewer.userId) })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/alerts/test',
    async handler(ctx) {
      adminOnly(ctx)
      tests(ctx.viewer.userId)
      const result = await sendPush({ title: 'YZI Works test', body: 'Alerts are working on this device.', url: '/recruitment/alerts', tag: 'test' }, { userId: ctx.viewer.userId })
      ctx.send(200, result)
    },
  },
]
