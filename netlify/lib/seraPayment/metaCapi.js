// Meta Conversions API (CAPI) helper for confirmed Sera Interview payments.
// Pure: callers pass env, fetch and the clock. Never logs PII or secrets.
import { createHash } from 'node:crypto'

export const DEFAULT_META_PIXEL_ID = '1424367117713924'
export const DEFAULT_META_GRAPH_API_VERSION = 'v27.0'
const DEFAULT_GRAPH_BASE = 'https://graph.facebook.com'
const DEFAULT_EVENT_SOURCE_URL = 'https://yziworks.com/meet-sera'

const META_COOKIE_RE = /^fb\.\d+\.\d+\.[\w-]{1,200}$/

/** Sanitizes browser `_fbp` / `_fbc` cookies sent from checkout so arbitrary text is never stored. */
export function sanitizeMetaCookies(meta) {
  if (!meta || typeof meta !== 'object') return null
  const out = {}
  if (typeof meta.fbp === 'string' && META_COOKIE_RE.test(meta.fbp.trim())) out.fbp = meta.fbp.trim()
  if (typeof meta.fbc === 'string' && META_COOKIE_RE.test(meta.fbc.trim())) out.fbc = meta.fbc.trim()
  return Object.keys(out).length ? out : null
}

/** Meta email normalization: lowercase, no whitespace. */
export function normalizeEmail(email) {
  if (typeof email !== 'string') return null
  const clean = email.replace(/\s+/g, '').toLowerCase()
  return clean.includes('@') ? clean : null
}

/** Meta phone normalization: digits only, no leading zeros, Indian country code `91` for 10-digit mobiles. */
export function normalizePhone(phone) {
  if (typeof phone !== 'string' && typeof phone !== 'number') return null
  const digits = String(phone).replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return null
  if (digits.length === 10) return `91${digits}`
  return digits.length >= 11 && digits.length <= 15 ? digits : null
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

/** Builds a single Meta CAPI `Purchase` event matching the browser Pixel `eventID` (`orderId`). */
export function buildPurchaseEvent({ order, eventTime, eventSourceUrl = DEFAULT_EVENT_SOURCE_URL }) {
  const email = normalizeEmail(order?.email)
  const phone = normalizePhone(order?.phone)
  const userData = {}
  if (email) userData.em = [sha256(email)]
  if (phone) userData.ph = [sha256(phone)]
  if (typeof order?.clientIp === 'string' && order.clientIp) userData.client_ip_address = order.clientIp
  if (typeof order?.clientUserAgent === 'string' && order.clientUserAgent) userData.client_user_agent = order.clientUserAgent
  if (typeof order?.meta?.fbp === 'string' && order.meta.fbp) userData.fbp = order.meta.fbp
  if (typeof order?.meta?.fbc === 'string' && order.meta.fbc) userData.fbc = order.meta.fbc

  const amountPaise = Number(order?.amountPaise ?? 0)
  return {
    event_name: 'Purchase',
    event_time: Math.floor(eventTime / 1000),
    event_id: order.orderId,
    action_source: 'website',
    event_source_url: eventSourceUrl,
    user_data: userData,
    custom_data: {
      value: Number((amountPaise / 100).toFixed(2)),
      currency: order.currency || 'INR',
      order_id: order.orderId,
      content_type: 'product',
      content_name: order.practiceJobId ? 'Sera AI Interview (Practice)' : 'Sera AI Interview',
    },
  }
}

/**
 * Sends a server-side `Purchase` event to Meta's Conversions API.
 * Skips cleanly when `META_CAPI_ACCESS_TOKEN` is unset. Never throws on network/API failure.
 */
export async function sendMetaPurchaseEvent({ order, env = process.env, fetchImpl = fetch, now = Date.now }) {
  const token = env.META_CAPI_ACCESS_TOKEN?.trim()
  if (!token) return { ok: false, skipped: true, reason: 'not_configured' }
  if (!order?.orderId) return { ok: false, skipped: true, reason: 'missing_order' }

  const pixelId = env.META_PIXEL_ID?.trim() || DEFAULT_META_PIXEL_ID
  const version = env.META_GRAPH_API_VERSION?.trim() || DEFAULT_META_GRAPH_API_VERSION
  const baseUrl = (env.META_GRAPH_API_BASE?.trim() || DEFAULT_GRAPH_BASE).replace(/\/+$/, '')
  const testEventCode = env.META_CAPI_TEST_EVENT_CODE?.trim()
  const eventSourceUrl = env.META_EVENT_SOURCE_URL?.trim() || DEFAULT_EVENT_SOURCE_URL

  const payload = {
    data: [buildPurchaseEvent({ order, eventTime: now(), eventSourceUrl })],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  }

  try {
    const res = await fetchImpl(`${baseUrl}/${encodeURIComponent(version)}/${encodeURIComponent(pixelId)}/events`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) {
      return { ok: false, status: res.status, error: `meta_capi_http_${res.status}` }
    }
    const json = await res.json().catch(() => ({}))
    return { ok: true, status: res.status, eventsReceived: json.events_received ?? null }
  } catch (err) {
    return { ok: false, error: err?.name || 'network_error' }
  }
}
