import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_META_PIXEL_ID,
  buildPurchaseEvent,
  normalizeEmail,
  normalizePhone,
  sanitizeMetaCookies,
  sendMetaPurchaseEvent,
  sha256,
} from './metaCapi.js'

const NOW = Date.parse('2026-12-26T05:00:00Z')

test('email and phone normalization follow Meta hashing rules', () => {
  assert.equal(normalizeEmail('  Priya Sharma @Example.COM '), 'priyasharma@example.com')
  assert.equal(normalizeEmail('not-an-email'), null)
  assert.equal(normalizeEmail(''), null)

  assert.equal(normalizePhone('9876543210'), '919876543210')
  assert.equal(normalizePhone('+91 98765-43210'), '919876543210')
  assert.equal(normalizePhone('09876543210'), '919876543210')
  assert.equal(normalizePhone(''), null)
})

test('sanitizeMetaCookies accepts valid Meta cookie shapes only', () => {
  assert.deepEqual(
    sanitizeMetaCookies({ fbp: 'fb.1.1700000000000.1234567890', fbc: 'fb.1.1700000000000.AbCdEf_123' }),
    { fbp: 'fb.1.1700000000000.1234567890', fbc: 'fb.1.1700000000000.AbCdEf_123' },
  )
  assert.equal(sanitizeMetaCookies({ fbp: 'bad-value', fbc: '<script>' }), null)
  assert.equal(sanitizeMetaCookies(undefined), null)
})

test('buildPurchaseEvent formats value, currency, event_id and hashed identifiers', () => {
  const order = {
    orderId: 'order_ABC123',
    amountPaise: 24900,
    currency: 'INR',
    email: 'Priya@Example.com',
    phone: '9876543210',
    clientIp: '203.0.113.10',
    clientUserAgent: 'Mozilla/5.0',
    meta: { fbp: 'fb.1.1700000000000.1234567890' },
  }
  const event = buildPurchaseEvent({ order, eventTime: NOW })
  assert.equal(event.event_name, 'Purchase')
  assert.equal(event.event_time, Math.floor(NOW / 1000))
  assert.equal(event.event_id, 'order_ABC123')
  assert.equal(event.action_source, 'website')
  assert.deepEqual(event.user_data, {
    em: [sha256('priya@example.com')],
    ph: [sha256('919876543210')],
    client_ip_address: '203.0.113.10',
    client_user_agent: 'Mozilla/5.0',
    fbp: 'fb.1.1700000000000.1234567890',
  })
  assert.deepEqual(event.custom_data, {
    value: 249,
    currency: 'INR',
    order_id: 'order_ABC123',
    content_type: 'product',
    content_name: 'Sera AI Interview',
  })
})

test('sendMetaPurchaseEvent skips when unconfigured and posts Bearer token when configured', async () => {
  const skipped = await sendMetaPurchaseEvent({
    order: { orderId: 'order_1', amountPaise: 24900 },
    env: {},
    fetchImpl: () => {
      throw new Error('should not fetch')
    },
  })
  assert.deepEqual(skipped, { ok: false, skipped: true, reason: 'not_configured' })

  let seen
  const sent = await sendMetaPurchaseEvent({
    order: { orderId: 'order_1', amountPaise: 24900, currency: 'INR', email: 'a@b.com', phone: '9876543210' },
    env: { META_CAPI_ACCESS_TOKEN: 'secret-tok', META_CAPI_TEST_EVENT_CODE: 'TEST99' },
    now: () => NOW,
    fetchImpl: async (url, init) => {
      seen = { url, init, body: JSON.parse(init.body) }
      return { ok: true, status: 200, json: async () => ({ events_received: 1 }) }
    },
  })
  assert.deepEqual(sent, { ok: true, status: 200, eventsReceived: 1 })
  assert.equal(seen.url, `https://graph.facebook.com/v27.0/${DEFAULT_META_PIXEL_ID}/events`)
  assert.equal(seen.init.headers.Authorization, 'Bearer secret-tok')
  assert.equal(seen.body.test_event_code, 'TEST99')
  assert.equal(seen.body.data[0].event_id, 'order_1')
  assert.equal(seen.body.data[0].custom_data.value, 249)
  assert.equal(seen.url.includes('secret-tok'), false, 'token must never appear in URL')
})
