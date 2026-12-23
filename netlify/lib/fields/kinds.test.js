import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as k from './kinds.js'
import { addYears, indiaToday } from './dates.js'

const ok = (kind, v) => kind.safeParse(v)
const pass = (kind, v, out) => {
  const r = ok(kind, v)
  assert.ok(r.success, `${JSON.stringify(v)} should pass: ${r.error?.issues?.[0]?.message}`)
  if (out !== undefined) assert.deepEqual(r.data, out)
}
const failWith = (kind, v, msg) => {
  const r = ok(kind, v)
  assert.ok(!r.success, `${JSON.stringify(v)} should fail`)
  if (msg) assert.match(r.error.issues[0].message, msg)
}

test('personName (AC-4)', () => {
  for (const v of ['Shivam Rao', 'शिवम', "O'Brien", 'J. R. Rao', 'Anne-Marie', 'D’Souza']) pass(k.personName, v)
  pass(k.personName, '  Shivam   Rao ', 'Shivam Rao')
  for (const v of ['Shivam123', '9011256256', '@@', 'S', '', '.Rao', 'a'.repeat(121)]) failWith(k.personName, v)
  failWith(k.personName, 'Shivam123', /letters only/)
})

test('email (AC-7)', () => {
  pass(k.email, ' A@B.com', 'a@b.com')
  pass(k.email, 'someone.name+tag@company.co.in')
  for (const v of ['a@b', 'not an email', '', `${'a'.repeat(250)}@b.com`]) failWith(k.email, v)
})

test('indianMobile (AC-2)', () => {
  pass(k.indianMobile, '+91 98765-43210', '9876543210')
  pass(k.indianMobile, '919876543210', '9876543210')
  pass(k.indianMobile, '09876543210', '9876543210')
  pass(k.indianMobile, '(98765) 43210', '9876543210')
  pass(k.indianMobile, 9876543210, '9876543210')
  for (const v of ['5876543210', '98765', '98765432101', 'abcdefghij', '']) failWith(k.indianMobile, v, /10 digit/)
})

test('otp and accessCode', () => {
  pass(k.otp(6), '123 456', '123456')
  failWith(k.otp(6), '12345', /6 digit/)
  failWith(k.otp(4), '12a4')
  pass(k.accessCode, ' yzi-2026_a ', 'YZI-2026_A')
  for (const v of ['AB', 'has space', 'x'.repeat(41)]) failWith(k.accessCode, v)
})

test('skillName (AC-5)', () => {
  for (const v of ['C++', 'C#', 'Node.js', 'HTML/CSS', 'Class 12', 'ASP.NET', 'R&D', 'Excel (Advanced)']) pass(k.skillName, v)
  for (const v of ['9011256256', 'a@b.com', 'www.acme.in', 'acme.com', 'X', '1234', 'a'.repeat(61), 'emoji 🙂']) failWith(k.skillName, v)
})

test('cityName', () => {
  for (const v of ['Pune', 'New Delhi', 'Navi Mumbai (CBD)', 'पुणे']) pass(k.cityName, v)
  for (const v of ['411001', 'P', 'Pune 1']) failWith(k.cityName, v)
})

test('orgText (AC-6)', () => {
  for (const v of ['Sales Executive – Pune', 'B2B Sales | Mumbai', 'Tata & Sons', '“Quoted” Co.', 'Grade ₹ 50%', 'Dev_Ops']) pass(k.orgText(), v)
  for (const v of ['Call 9876543210', 'mail a@b.com', 'acme.com jobs', '1234', 'X', 'Hello <b>']) failWith(k.orgText(), v)
  failWith(k.orgText(), 'Call 9876543210', /phone number/)
})

test('link (AC-8)', () => {
  pass(k.link(200), 'acme.in', 'https://acme.in')
  pass(k.link(200), 'https://acme.in', 'https://acme.in')
  pass(k.link(200), 'http://shop.acme.co.in/path', 'http://shop.acme.co.in/path')
  for (const v of ['acme', 'ftp://acme.in', 'acme .in', `https://${'a'.repeat(200)}.in`]) failWith(k.link(200), v)
})

test('freeText (AC-9)', () => {
  for (const v of ['I did a B.Com and an M.Com.', 'Batches 2024 2025 2026', 'Pay 3 00 000 - 4 00 000 a year', 'Know ASP.NET and VB.NET', 'Line one\r\nLine two'])
    pass(k.freeText(2000), v)
  failWith(k.freeText(2000), 'Call me on 98765 43210', /phone number/)
  failWith(k.freeText(2000), 'Write to careers@company.com', /email address/)
  failWith(k.freeText(2000), 'See https://x.io', /link/)
  failWith(k.freeText(2000), 'Visit acme.in today', /link/)
  failWith(k.freeText(5), 'too long text', /under 5/)
})

test('count, paise, rupees (AC-10)', () => {
  pass(k.count(1, 84), '40', 40)
  pass(k.count(0, 50), 0, 0)
  failWith(k.count(0, 50), '', /number/)
  failWith(k.count(1, 84), 85, /1 to 84/)
  failWith(k.count(1, 84), 'abc', /number/)
  failWith(k.rupees, '12.5', /whole rupees/)
  pass(k.rupees, '1,00,000', 100000)
  pass(k.paise, 100)
  failWith(k.paise, 99)
  failWith(k.paise, 1_000_000_001)
})

test('isoDate and ranges (AC-11)', () => {
  const today = indiaToday()
  const dob = k.isoDate(k.DATE_RANGES.birthDate)
  pass(dob, addYears(today, -20))
  failWith(dob, addYears(today, -10), /age 14 to 100/)
  failWith(dob, '2001-02-30', /real date/)
  const start = k.isoDate(k.DATE_RANGES.todayToYears(2, 'start date'))
  pass(start, today)
  failWith(start, '2020-01-01', /past/)
  failWith(start, addYears(today, 3), /within 2 years/)
  const filter = k.isoDate(k.DATE_RANGES.filter)
  failWith(filter, '2019-12-31')
})

test('isoDateTime', () => {
  const soon = new Date(Date.now() + 86_400_000)
  pass(k.isoDateTime(1), soon.toISOString())
  failWith(k.isoDateTime(1), '2020-01-01T10:00', /from now/)
  failWith(k.isoDateTime(1), 'tomorrow', /real date/)
})

test('optional, oneOf, tagIds', () => {
  const o = k.optional(k.personName)
  pass(o, '', null)
  pass(o, '   ', null)
  pass(o, null, null)
  pass(o, undefined, null)
  failWith(o, 'Shivam123', /letters only/)
  failWith(k.oneOf(['a', 'b']), 'c', /options/)
  const id = '123e4567-e89b-12d3-a456-426614174000'
  pass(k.tagIds(3), [id, id], [id])
  failWith(k.tagIds(1), [id, '223e4567-e89b-12d3-a456-426614174000'])
})
