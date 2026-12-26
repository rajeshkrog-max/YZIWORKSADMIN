// Browser helper for Meta Pixel (ID 1424367117713924).
// The base snippet lives in index.html; it loads fbevents.js, tracks PageView,
// and listens to SPA History API navigation automatically.

export const META_PIXEL_ID = '1424367117713924'

const firedOrders = new Set()

function readCookie(name) {
  if (typeof document === 'undefined' || !document.cookie) return undefined
  const prefix = `${name}=`
  const part = document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith(prefix))
  if (!part) return undefined
  const raw = decodeURIComponent(part.slice(prefix.length))
  return raw && raw.length <= 255 ? raw : undefined
}

/** Reads Meta browser/click cookies (`_fbp`, `_fbc`) so the server CAPI event can match them. */
export function getMetaCookies() {
  const fbp = readCookie('_fbp')
  const fbc = readCookie('_fbc')
  if (!fbp && !fbc) return undefined
  return { ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) }
}

/**
 * Fires a Meta Pixel Purchase event with the real transaction amount and a shared
 * `eventID` (`orderId`) so Meta deduplicates it against the server Conversions API event.
 */
export function trackMetaPurchase({ valuePaise, currency = 'INR', orderId, contentName } = {}) {
  if (typeof window === 'undefined' || typeof window.fbq !== 'function') return false
  if (typeof valuePaise !== 'number' || !Number.isFinite(valuePaise) || valuePaise < 0) return false
  if (orderId && firedOrders.has(orderId)) return false

  const value = Number((valuePaise / 100).toFixed(2))
  const params = {
    value,
    currency: currency || 'INR',
    ...(contentName ? { content_name: contentName, content_type: 'product' } : {}),
  }

  if (orderId) {
    firedOrders.add(orderId)
    window.fbq('track', 'Purchase', params, { eventID: orderId })
  } else {
    window.fbq('track', 'Purchase', params)
  }
  return true
}
