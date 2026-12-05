import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeLevel, redactContacts, resumeProfile } from './profile.js'

test('resumeProfile keeps only known levels and sane years', () => {
  assert.deepEqual(resumeProfile({ level: 'experienced', yearsExperience: 6.25, brief: '  Support lead.  ' }), {
    level: 'experienced',
    yearsExperience: 6.3,
    brief: 'Support lead.',
  })
  assert.deepEqual(resumeProfile({ level: 'senior', yearsExperience: -1, brief: '' }), { level: null, yearsExperience: null, brief: null })
  assert.deepEqual(resumeProfile(undefined), { level: null, yearsExperience: null, brief: null })
})

test('redactContacts removes email, phone and links but keeps dates', () => {
  const out = redactContacts('Priya, priya.k@mail.com, +91 98765 43210, linkedin.com/in/priya. Zendesk 2019 - 2023, 2023-2025.')
  assert.ok(!out.includes('priya.k@mail.com') && out.includes('[email]'))
  assert.ok(!out.includes('98765') && out.includes('[phone]'))
  assert.ok(out.includes('[link]'))
  assert.ok(out.includes('2019 - 2023') && out.includes('2023-2025'))
})

test('describeLevel', () => {
  assert.equal(describeLevel({ level: 'experienced', yearsExperience: 6 }), 'Experienced (3+ years of work), about 6 years')
  assert.equal(describeLevel({ level: 'fresher', yearsExperience: 0 }), 'Fresher (0–1 year of work)')
  assert.equal(describeLevel({}), '')
})
