// Spec 0020 (AC-15, AC-16): the field rules in front of the website form handlers, and the log only switch.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { FORM_ROUTES, guardContact, guardFields, resetLogOnly } from './formEndpoints.js'
import { enforceOrLog, readLogOnly } from './fieldRules.js'
import { tenDigits } from './formPhones.js'

const call = (handler, body) => handler({ httpMethod: 'POST', body: JSON.stringify(body) })
const parse = (out) => ({ status: out.statusCode, body: JSON.parse(out.body) })
const ok = async () => ({ statusCode: 200, body: JSON.stringify({ ok: true }) })
const builder = (formData) => ({ formType: 'builder', formData: { firstName: 'Asha', lastName: 'Rao', email: 'asha@example.com', phone: '9876543210', about: 'I build things', ...formData } })

afterEach(() => {
  delete process.env.FIELD_RULES_LOG_ONLY
  resetLogOnly()
})

test('AC-15: check-application refuses a bad field with the field and plain words, and passes a good form', async () => {
  const check = FORM_ROUTES['check-application'].handler
  assert.deepEqual(parse(await call(check, builder({}))), { status: 200, body: { ok: true } })
  assert.deepEqual(parse(await call(check, builder({ firstName: 'Asha123' }))), { status: 400, body: { error: 'Please use letters only in your name', field: 'firstName' } })
  assert.equal(parse(await call(check, { formType: 'partner', formData: { fullName: 'Ravi Kumar', city: '411001' } })).body.field, 'city')
  assert.equal(parse(await call(check, { formType: 'other', formData: {} })).status, 400)
  assert.equal(parse(await call(check, null)).status, 400, 'a JSON null body is a 400, not a 500')
})

test('AC-15: verify-otp checks formData in both request shapes before the handler sends any email', async () => {
  let calls = 0
  const inner = async () => ((calls += 1), ok())
  const guarded = guardFields(inner)
  // The widget shape (msg91Token) and the older shape (no token) both carry formData.
  assert.equal(parse(await call(guarded, { ...builder({ about: 'Call me on 98765 43210' }), msg91Token: 't' })).body.field, 'about')
  assert.equal(parse(await call(guarded, builder({ phone: '12345' }))).body.field, 'phone')
  assert.equal(calls, 0)
  assert.equal((await call(guarded, { ...builder({}), msg91Token: 't' })).statusCode, 200)
  assert.equal(calls, 1)
})

test('AC-16: log only lets the request through and logs field and rule, never the value', async () => {
  process.env.FIELD_RULES_LOG_ONLY = 'sera, early ,contact,bogus'
  const lines = []
  const original = console.warn
  console.warn = (line) => lines.push(line)
  try {
    const guarded = guardContact(ok)
    const out = await call(guarded, { name: 'Asha', email: 'asha@example.com', phone: '9876543210', subject: 'Hello', message: 'Reach me at 98765 43210' })
    assert.equal(out.statusCode, 200)
  } finally {
    console.warn = original
  }
  assert.equal(lines.length, 1)
  assert.match(lines[0], /contact send-contact field=message/)
  assert.doesNotMatch(lines[0], /98765/)
  assert.deepEqual([...readLogOnly('sera, early ,contact,bogus')], ['sera', 'early', 'contact'])
  assert.equal(enforceOrLog(new Set(), 'sera', 'x', { ok: false, field: 'f', message: 'm' }), true)
})

test('AC-15: duplicate applicant hashes use the indianMobile cleaning; old inputs give the same 10 digits', () => {
  for (const v of ['9876543210', '+91 98765 43210', '919876543210', '098765-43210']) assert.equal(tenDigits(v), '9876543210', v)
  for (const v of ['5876543210', '12345', '']) assert.equal(tenDigits(v), null, v)
})
