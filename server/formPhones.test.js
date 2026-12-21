// QA 13 Dec item 18: one application per phone number and form (server/formPhones.js, formEndpoints.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import { createPhoneStore, tenDigits } from './formPhones.js'
import { FORM_ROUTES, guardApplication, resetPhoneStore } from './formEndpoints.js'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'yzi-phones-'))
const apply = (formType, phone, extra = {}) => ({ httpMethod: 'POST', body: JSON.stringify({ formType, formData: { phone }, ...extra }) })

test('tenDigits accepts an Indian mobile, with or without +91, and nothing else', () => {
  assert.equal(tenDigits('9876543210'), '9876543210')
  assert.equal(tenDigits('+91 98765 43210'), '9876543210')
  assert.equal(tenDigits('1234567890'), null)
  assert.equal(tenDigits('98765'), null)
  assert.equal(tenDigits(undefined), null)
})

test('the store remembers a number per form, keeps no number on disk, and survives a restart', async () => {
  const dir = await tmp()
  const a = createPhoneStore({ dir, secret: 's1' })
  assert.equal(await a.has('builder', '9876543210'), false)
  await a.add('builder', '9876543210')
  assert.equal(await a.has('builder', '9876543210'), true)
  assert.equal(await a.has('builder', '+91 9876543210'), true)
  assert.equal(await a.has('partner', '9876543210'), false, 'the other form is separate')
  assert.equal(await createPhoneStore({ dir, secret: 's1' }).has('builder', '9876543210'), true)
  assert.equal(await createPhoneStore({ dir, secret: 'other' }).has('builder', '9876543210'), false, 'a different key does not match')
  const raw = await fs.readFile(path.join(dir, 'form_phones.json'), 'utf8')
  assert.ok(!raw.includes('9876543210'))
})

test('the store fails open: a broken file never blocks anyone', async () => {
  const dir = await tmp()
  await fs.writeFile(path.join(dir, 'form_phones.json'), '{not json')
  const store = createPhoneStore({ dir })
  assert.equal(await store.has('builder', '9876543210'), false)
})

test('many numbers added at once are all kept', async () => {
  const dir = await tmp()
  const store = createPhoneStore({ dir })
  const numbers = Array.from({ length: 20 }, (_, i) => `98765432${String(i).padStart(2, '0')}`)
  await Promise.all(numbers.map((n) => store.add('builder', n)))
  for (const n of numbers) assert.equal(await store.has('builder', n), true)
})

test('verify-otp: a proven number is remembered and a second application is refused; a forged one is not remembered', async () => {
  process.env.SERA_ALLOW_MOCK_LOGIN = '1'
  resetPhoneStore(createPhoneStore({ dir: await tmp(), secret: 't' }))
  let sent = 0
  const guarded = guardApplication(async () => {
    sent += 1
    return { statusCode: 200, body: JSON.stringify({ success: true }) }
  })
  // someone posts a number without a valid code: the application email goes, nothing is remembered
  assert.equal((await guarded(apply('builder', '9123456789'))).statusCode, 200)
  assert.equal((await guarded(apply('builder', '9123456789', { msg91Token: 'wrong' }))).statusCode, 200)
  assert.equal((await guarded(apply('builder', '9123456789'))).statusCode, 200, 'the real owner is not locked out')
  // the real owner, with a proven code
  assert.equal((await guarded(apply('builder', '9123456789', { msg91Token: 'mock-otp' }))).statusCode, 200)
  const again = await guarded(apply('builder', '9123456789', { msg91Token: 'mock-otp' }))
  assert.equal(again.statusCode, 409)
  assert.equal(JSON.parse(again.body).code, 'phone_already_applied')
  assert.equal(sent, 4, 'a refused application sends no email')
  assert.equal((await guarded(apply('partner', '9123456789', { msg91Token: 'mock-otp' }))).statusCode, 200, 'the partner form is separate')
  const check = await FORM_ROUTES['check-phone'].handler({ httpMethod: 'POST', body: JSON.stringify({ formType: 'builder', phone: '9123456789' }) })
  assert.equal(JSON.parse(check.body).taken, true)
  const free = await FORM_ROUTES['check-phone'].handler({ httpMethod: 'POST', body: JSON.stringify({ formType: 'builder', phone: '9000000001' }) })
  assert.equal(JSON.parse(free.body).taken, false)
  const bad = await FORM_ROUTES['check-phone'].handler({ httpMethod: 'POST', body: JSON.stringify({ formType: 'builder', phone: '123' }) })
  assert.equal(bad.statusCode, 400)
  resetPhoneStore()
})

test('a failed application is not remembered, so the person can try again', async () => {
  process.env.SERA_ALLOW_MOCK_LOGIN = '1'
  resetPhoneStore(createPhoneStore({ dir: await tmp(), secret: 't' }))
  const failing = guardApplication(async () => ({ statusCode: 500, body: '{}' }))
  await failing(apply('builder', '9222222222', { msg91Token: 'mock-otp' }))
  const ok = guardApplication(async () => ({ statusCode: 200, body: '{}' }))
  assert.equal((await ok(apply('builder', '9222222222', { msg91Token: 'mock-otp' }))).statusCode, 200)
  resetPhoneStore()
})
