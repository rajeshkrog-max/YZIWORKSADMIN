// Spec 0020 (AC-2): the browser typing filters in src/components/forms/useFieldForm.js. A phone number gives the
// same 10 digits whether it is pasted or typed one key at a time, with or without +91 or a leading 0.
import test from 'node:test'
import assert from 'node:assert/strict'
import { codeInput, digitInput, phoneInput } from '../src/components/forms/useFieldForm.js'

const typed = (text, filter) => [...text].reduce((v, ch) => filter(v + ch), '')

test('phone: pasted or typed key by key, every common form becomes the 10 digits', () => {
  for (const t of ['+91 98765 43210', '+91-98765-43210', '9876543210', '09876543210', '919876543210', '98765 43210']) {
    assert.equal(phoneInput(t), '9876543210', `pasted ${t}`)
    assert.equal(typed(t, phoneInput), '9876543210', `typed ${t}`)
  }
  assert.equal(phoneInput('+9'), '+9', 'the country code may be typed')
  assert.equal(phoneInput('abc98'), '98', 'letters never get in')
  assert.equal(phoneInput('9198765432'), '9198765432', 'a real number that starts with 91 stays')
})

test('digit and code filters', () => {
  assert.equal(digitInput('12a3', 2), '12')
  assert.equal(codeInput('yzi test-1!'), 'YZITEST-1')
})
