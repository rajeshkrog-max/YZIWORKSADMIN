// Razorpay helpers for the New User payment. Pure: the caller passes keys, fetch and the clock.
//
// Why this exists: a candidate can pay and still never reach POST /payment/verify (tab closed in the
// Razorpay handler, phone locked, network gone right after paying). Their money is taken but our order
// stays "created". Before asking anyone to pay, the server reads that email's recent unpaid orders back
// from Razorpay (GET /v1/orders/{id}/payments) and treats a captured or authorized payment as verified,
// so nobody is ever charged twice and a refresh never loses a payment.

import { createHmac, timingSafeEqual } from 'node:crypto'

// RAZORPAY_API_BASE exists only so the tests can point at a fake Razorpay.
export const razorpayBase = (env = process.env) => env.RAZORPAY_API_BASE || 'https://api.razorpay.com'

export { samePurpose }
export const PAID_STATUSES = new Set(['captured', 'authorized'])
export const RECONCILE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000 // older unpaid orders are not checked again
export const ORDER_REUSE_MS = 30 * 60 * 1000 // a fresh unpaid order is offered again instead of a new one

const basicAuth = (keyId, keySecret) => `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`

// → the Razorpay order { id, ... }. Throws with `status` on a refusal.
export async function createRazorpayOrder({ keyId, keySecret, amountPaise, notes, env = process.env, fetchImpl = fetch, now = Date.now }) {
  const res = await fetchImpl(`${razorpayBase(env)}/v1/orders`, {
    method: 'POST',
    headers: { Authorization: basicAuth(keyId, keySecret), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: `sera_${now()}`, notes }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw Object.assign(new Error(`Razorpay order creation failed (${res.status}): ${await res.text().catch(() => '')}`), { status: res.status })
  return res.json()
}

// → [payment] for one order. Throws with `status` on a refusal.
export async function listOrderPayments(orderId, { keyId, keySecret, env = process.env, fetchImpl = fetch }) {
  const res = await fetchImpl(`${razorpayBase(env)}/v1/orders/${encodeURIComponent(orderId)}/payments`, {
    headers: { Authorization: basicAuth(keyId, keySecret) },
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw Object.assign(new Error(`Razorpay payments lookup failed (${res.status})`), { status: res.status })
  const data = await res.json()
  return Array.isArray(data?.items) ? data.items : []
}

// The payment that settled this order, if any (captured first, then authorized).
export function pickPaidPayment(payments) {
  const paid = (payments ?? []).filter((p) => PAID_STATUSES.has(p?.status) && p?.id)
  return paid.find((p) => p.status === 'captured') ?? paid[0] ?? null
}

const sameEmail = (a, b) => typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase()

// A practice order (spec 0016) is tagged with its job; an order with no tag is a normal interview's. A payment only ever
// counts towards the same kind: a practice payment is never credit for the normal interview, and the other way round.
const samePurpose = (order, practiceJobId) => (order.practiceJobId ?? null) === (practiceJobId ?? null)

/** Orders still worth asking Razorpay about: this email, never verified, recent. `practiceJobId`: only that practice's orders (default: normal interview orders). */
export function ordersToReconcile(orders, email, now = Date.now(), practiceJobId = null) {
  return orders.filter(
    (o) => sameEmail(o.email, email) && samePurpose(o, practiceJobId) && o.status === 'created' && now - Date.parse(o.createdAt ?? o.updatedAt ?? 0) < RECONCILE_MAX_AGE_MS,
  )
}

/** A verified payment of this email that no interview has used yet (oldest first). `practiceJobId` as above. */
export function unusedPayment(orders, email, practiceJobId = null) {
  return (
    orders
      .filter((o) => sameEmail(o.email, email) && samePurpose(o, practiceJobId) && o.status === 'verified' && !o.used && o.paymentId)
      .sort((a, b) => Date.parse(a.updatedAt ?? 0) - Date.parse(b.updatedAt ?? 0))[0] ?? null
  )
}

// --- Webhook (spec 0004 child, W-1 to W-5) ---

const PAID_EVENTS = new Set(['payment.authorized', 'payment.captured', 'order.paid'])

/** X-Razorpay-Signature is the hex HMAC SHA256 of the raw request body with the webhook secret. */
export function verifyWebhookSignature(rawBody, signature, secret) {
  if (typeof rawBody !== 'string' || typeof signature !== 'string' || !secret) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

/**
 * What one webhook event changes on one of our orders. It only ever moves an order towards `verified`
 * and never touches `used`, so a repeated or late event cannot give a second interview.
 * `order` is null when we did not create it. → { update: fields to merge | null, outcome }
 */
export function applyPaymentEvent(order, event, now = Date.now()) {
  const name = event?.event
  const payment = event?.payload?.payment?.entity
  const none = (outcome) => ({ update: null, outcome })
  if ((!PAID_EVENTS.has(name) && name !== 'payment.failed') || !payment?.id) return none('ignored_event')
  if (!order) return none('ignored_unknown_order')
  const at = new Date(now).toISOString()
  if (name === 'payment.failed') {
    if (order.status === 'verified') return none('ignored_event') // a failed try before the one that paid
    const lastFailure = { code: payment.error_code ?? null, reason: payment.error_reason ?? null, at }
    return { update: { lastFailure, webhookAt: at }, outcome: 'failure_recorded' }
  }
  if (payment.amount !== order.amountPaise || payment.currency !== order.currency) return none('ignored_amount')
  if (order.status !== 'verified') {
    return { update: { paymentId: payment.id, status: 'verified', used: false, verifiedVia: 'webhook', webhookAt: at }, outcome: 'verified' }
  }
  if (order.paymentId === payment.id) return { update: { webhookAt: at }, outcome: 'already_verified' }
  // A different payment on a paid order: the person was charged twice and is owed a refund.
  const extra = order.extraPaymentIds ?? []
  return { update: { extraPaymentIds: extra.includes(payment.id) ? extra : [...extra, payment.id], webhookAt: at }, outcome: 'second_payment' }
}
