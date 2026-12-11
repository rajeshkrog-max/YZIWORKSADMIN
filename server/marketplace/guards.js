// What the spec 0012 route files share: who may call, and how often.
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { MarketplaceError, forbidden } from '../db/errors.js'
import { createRateLimiter } from './deps.js'

export function signedIn(ctx) {
  if (!ctx.viewer.userId) throw new MarketplaceError(401, { error: 'sign_in_required' })
}

/** Under /hr/ the router has already asked for HR rights; these routes need an admin or owner. */
export function adminOnly(ctx) {
  signedIn(ctx)
  if (!isAdminViewer(ctx.viewer)) throw forbidden()
}

/** A limiter that throws 429 itself: `limit(key)`. */
export function limiter(max, windowMs) {
  const bucket = createRateLimiter({ windowMs, max })
  return (key) => {
    if (!bucket.hit(key).allowed) throw new MarketplaceError(429, { error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes and try again.' })
  }
}

export const MINUTE = 60 * 1000
export const HOUR = 60 * MINUTE
export const UUID = '([0-9a-fA-F-]{36})'
