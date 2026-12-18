// Spec 0004 child: the Razorpay webhook rules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { applyPaymentEvent, verifyWebhookSignature } from './index.js'

const NOW = Date.parse('2026-12-11T12:00:00Z')
const AT = '2026-12-11T12:00:00.000Z'
const order = (over = {}) => ({ orderId: 'order_1', amountPaise: 24900, currency: 'INR', status: 'created', ...over })
const event = (name, over = {}) => ({ event: name, payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 24900, currency: 'INR', ...over } } } })

test('the signature is the HMAC of the exact raw body', () => {
  const body = '{"event":"payment.captured","note":"₹249"}'
  const good = createHmac('sha256', 'whsec').update(body).digest('hex')
  assert.equal(verifyWebhookSignature(body, good, 'whsec'), true)
  assert.equal(verifyWebhookSignature(`${body} `, good, 'whsec'), false, 'a changed body')
  assert.equal(verifyWebhookSignature(body, good, 'other'), false)
  assert.equal(verifyWebhookSignature(body, good.slice(1), 'whsec'), false)
  assert.equal(verifyWebhookSignature(body, undefined, 'whsec'), false)
  assert.equal(verifyWebhookSignature(body, good, ''), false)
})

test('a paid event verifies a new order', () => {
  for (const name of ['payment.authorized', 'payment.captured', 'order.paid']) {
    assert.deepEqual(applyPaymentEvent(order(), event(name), NOW), {
      update: { paymentId: 'pay_1', status: 'verified', used: false, verifiedVia: 'webhook', webhookAt: AT },
      outcome: 'verified',
    })
  }
})

test('a repeat changes only webhookAt and never frees a used payment', () => {
  const paid = order({ status: 'verified', paymentId: 'pay_1', used: true })
  assert.deepEqual(applyPaymentEvent(paid, event('payment.captured'), NOW), { update: { webhookAt: AT }, outcome: 'already_verified' })
})

test('a second payment on a paid order is kept for a refund, once', () => {
  const paid = order({ status: 'verified', paymentId: 'pay_1', used: true })
  const first = applyPaymentEvent(paid, event('payment.captured', { id: 'pay_2' }), NOW)
  assert.deepEqual(first, { update: { extraPaymentIds: ['pay_2'], webhookAt: AT }, outcome: 'second_payment' })
  const again = applyPaymentEvent({ ...paid, ...first.update }, event('order.paid', { id: 'pay_2' }), NOW)
  assert.deepEqual(again.update.extraPaymentIds, ['pay_2'])
})

test('a failure is recorded without closing the order, and never undoes a payment', () => {
  const failed = event('payment.failed', { error_code: 'BAD_REQUEST_ERROR', error_reason: 'payment_failed' })
  assert.deepEqual(applyPaymentEvent(order(), failed, NOW), {
    update: { lastFailure: { code: 'BAD_REQUEST_ERROR', reason: 'payment_failed', at: AT }, webhookAt: AT },
    outcome: 'failure_recorded',
  })
  assert.equal(applyPaymentEvent(order({ status: 'verified', paymentId: 'pay_0' }), failed, NOW).update, null)
})

test('a wrong amount or currency, an unknown order and other events change nothing', () => {
  assert.deepEqual(applyPaymentEvent(order(), event('payment.captured', { amount: 100 }), NOW), { update: null, outcome: 'ignored_amount' })
  assert.equal(applyPaymentEvent(order(), event('payment.captured', { currency: 'USD' }), NOW).outcome, 'ignored_amount')
  assert.equal(applyPaymentEvent(null, event('payment.captured'), NOW).outcome, 'ignored_unknown_order')
  assert.equal(applyPaymentEvent(order(), event('refund.processed'), NOW).outcome, 'ignored_event')
  assert.equal(applyPaymentEvent(order(), { event: 'payment.captured' }, NOW).outcome, 'ignored_event')
  assert.equal(applyPaymentEvent(order(), {}, NOW).outcome, 'ignored_event')
})
