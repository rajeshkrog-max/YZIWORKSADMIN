import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as z from 'zod'
import { count, email, freeText, optional, paise, personName } from './kinds.js'
import { formErrors, parseForm, withRules } from './parseForm.js'

const form = withRules(
  z.object({ name: optional(personName), email: optional(email), about: optional(freeText(50)), hours: optional(count(1, 84)), payMin: optional(paise), payMax: optional(paise) }),
  {
    codes: { hours: 'hours_per_week' },
    rules: [{ fields: ['payMin', 'payMax'], check: (v) => (v.payMin != null && v.payMax != null && v.payMin > v.payMax ? { key: 'payMin', message: 'From cannot be above to' } : null) }],
  },
)

test('checks only the keys sent, and cleans them', () => {
  const r = parseForm(form, { name: ' Shivam  Rao ', email: ' A@B.com', other: 'kept out' })
  assert.deepEqual(r, { ok: true, value: { name: 'Shivam Rao', email: 'a@b.com' } })
})

test('refuses with the field code and a plain message (AC-1)', () => {
  assert.deepEqual(parseForm(form, { hours: 99 }), { ok: false, key: 'hours', field: 'hours_per_week', message: 'Please enter a number from 1 to 84' })
  const r = parseForm(form, { name: 'Shivam123' }, { codes: { name: 'full_name' } })
  assert.equal(r.field, 'full_name')
})

test('an unchanged stored value passes (AC-12)', () => {
  const before = { name: 'Shivam123', about: 'call 9876543210' }
  assert.equal(parseForm(form, { name: ' Shivam123 ', about: 'call 9876543210' }, { before }).ok, true)
  assert.equal(parseForm(form, { name: 'Shivam1234' }, { before }).ok, false)
})

test('cross field rule runs only when one of its fields changed (AC-12)', () => {
  const before = { payMin: 500, payMax: 100 }
  assert.equal(parseForm(form, { payMin: 500, payMax: 100 }, { before }).ok, true)
  const r = parseForm(form, { payMin: 600 }, { before })
  assert.equal(r.ok, false)
  assert.equal(r.key, 'payMin')
  assert.equal(parseForm(form, { payMin: 100, payMax: 200 }).ok, true)
})

test('all: true checks missing keys too; formErrors lists every error', () => {
  assert.equal(parseForm(form, {}, { all: true }).ok, true) // every field optional
  const errors = formErrors(form, { name: '1', email: 'x', hours: '' })
  assert.deepEqual(Object.keys(errors).sort(), ['email', 'name'])
})
