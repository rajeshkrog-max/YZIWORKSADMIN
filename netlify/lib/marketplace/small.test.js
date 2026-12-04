// Spec 0006: the age rule (AC-4), slugs (AC-16), masking (AC-12), Google job fields (call 15) and the
// personal field list (call 6). Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { ageOn, indiaToday, meetsAgeRule, toDateOnly } from './age.js'
import { opportunitySlug } from './slug.js'
import { defaultMaskedLabel } from './maskedLabel.js'
import { toGoogleEmploymentType, toGoogleUnitText } from './employmentType.js'
import { PERSONAL_FIELDS, isPersonalField, toColumnName } from './personalFields.js'

test('indiaToday uses India time: 23:30 UTC is already the next day', () => {
  assert.equal(indiaToday(new Date('2026-11-28T23:30:00Z')), '2026-11-29')
  assert.equal(indiaToday(new Date('2026-11-28T18:00:00Z')), '2026-11-28')
})

test('age: 17 years 364 days refused, 18 today allowed, 29 February turns 18 on 1 March', () => {
  assert.deepEqual(meetsAgeRule({ birthDate: '2008-11-30', today: '2026-11-29' }), { ok: false, error: 'age_rule' })
  assert.deepEqual(meetsAgeRule({ birthDate: '2008-11-29', today: '2026-11-29' }), { ok: true })
  // 18 on India's date while it is still the day before in UTC
  assert.deepEqual(meetsAgeRule({ birthDate: '2008-11-29', today: indiaToday(new Date('2026-11-28T23:30:00Z')) }), { ok: true })
  assert.equal(ageOn('2008-02-29', '2026-02-28'), 17)
  assert.equal(ageOn('2008-02-29', '2026-03-01'), 18)
  assert.equal(ageOn('2008-02-29', '2028-02-29'), 20)
  // A Prisma @db.Date value is a Date at UTC midnight.
  assert.equal(ageOn(new Date('2008-11-29T00:00:00Z'), '2026-11-29'), 18)
})

test('age: guardian, legacy exemption, and bad input', () => {
  assert.deepEqual(meetsAgeRule({ birthDate: '2010-01-01', guardianVerified: true, today: '2026-11-29' }), { ok: true })
  assert.deepEqual(meetsAgeRule({ birthDate: '2010-01-01', guardianVerified: false, today: '2026-11-29' }), { ok: false, error: 'age_rule' })
  assert.deepEqual(meetsAgeRule({ birthDate: null, legacySeraUser: true, emailVerified: true }), { ok: true })
  assert.deepEqual(meetsAgeRule({ birthDate: null, legacySeraUser: true, emailVerified: false }), { ok: false, error: 'age_rule' })
  assert.deepEqual(meetsAgeRule({ birthDate: null, legacySeraUser: false, emailVerified: true }), { ok: false, error: 'age_rule' })
  assert.deepEqual(meetsAgeRule({ birthDate: '2030-01-01', guardianVerified: true, today: '2026-11-29' }), { ok: false, error: 'age_rule' })
  assert.deepEqual(meetsAgeRule({ birthDate: '2008-02-30', today: '2026-11-29' }), { ok: false, error: 'age_rule' })
  assert.equal(toDateOnly('2026-13-01'), null)
})

test('slugs', () => {
  assert.equal(opportunitySlug('Data Entry Operator', 'Pune'), 'data-entry-operator-pune')
  assert.equal(opportunitySlug('Café Barista (weekends)!', 'Navi Mumbai'), 'cafe-barista-weekends-navi-mumbai')
  assert.equal(opportunitySlug('डेटा एंट्री', null), 'work')
  assert.equal(opportunitySlug('', ''), 'work')
  assert.equal(opportunitySlug('Delivery partner Pune', 'Pune'), 'delivery-partner-pune')
  const long = opportunitySlug('word '.repeat(40), 'Bengaluru')
  assert.ok(long.length <= 80)
  assert.doesNotMatch(long, /-$/)
})

test('masked labels', () => {
  assert.equal(defaultMaskedLabel('Pune', 'Logistics'), 'A Pune Logistics company')
  assert.equal(defaultMaskedLabel('Pune', null), 'A company')
  assert.equal(defaultMaskedLabel('', 'Retail'), 'A company')
})

test('Google job fields', () => {
  assert.equal(toGoogleEmploymentType('full_time'), 'FULL_TIME')
  assert.equal(toGoogleEmploymentType('shift'), 'PART_TIME')
  assert.equal(toGoogleEmploymentType('internship'), 'INTERN')
  for (const s of ['freelance', 'contract', 'project', 'task']) assert.equal(toGoogleEmploymentType(s), 'CONTRACTOR')
  assert.equal(toGoogleEmploymentType('temporary'), 'TEMPORARY')
  assert.equal(toGoogleEmploymentType('hyperlocal'), 'OTHER')
  assert.equal(toGoogleEmploymentType('unknown'), 'OTHER')
  assert.equal(toGoogleUnitText('month'), 'MONTH')
  for (const u of ['project', 'task', 'shift']) assert.equal(toGoogleUnitText(u), null)
})

test('personal fields', () => {
  assert.ok(isPersonalField('user', 'phone'))
  assert.ok(isPersonalField('application', 'statusReason'))
  assert.equal(isPersonalField('application', 'status'), false)
  assert.equal(isPersonalField('employer', 'contactPhone'), false, 'employer contact fields are business data')
  assert.equal(toColumnName('emailVerifiedAt'), 'email_verified_at')
  assert.ok(Object.isFrozen(PERSONAL_FIELDS.user))
})
