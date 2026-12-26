import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateRows } from '../marketplace/jobImport.js'
import { formErrors, parseForm } from './parseForm.js'
import { addDays, indiaToday } from './dates.js'
import { employerForm, jobForm, jobScreen, newTagLabel, profileForm, signInForm } from './forms.js'

test('AC-13: an import row that breaks a rule is listed with its column; valid rows still import', () => {
  const lookups = { engagementTypes: new Map([['fulltime', { id: 'ft', active: true }]]), cities: new Map([['pune', { id: 'pune', active: true }]]), skills: new Map(), employers: new Map() }
  const row = (n, cells) => ({ rowNumber: n, cells: { title: 'Counter help', company_name: 'Shop Co', description: 'Billing work', engagement_type: 'Full-Time', work_mode: 'On site', city: 'Pune', ...cells }, extraCells: false })
  const { valid, failures } = validateRows(
    [row(2, {}), row(3, { title: 'Call 9876543210' }), row(4, { skills: '9011256256' }), row(5, { description: 'Mail hr@shop.in' }), row(6, { openings: '5000' })],
    lookups,
  )
  assert.deepEqual(valid.map((v) => v.rowNumber), [2])
  const reasons = Object.fromEntries(failures.map((f) => [f.row, f.reason]))
  assert.match(reasons[3], /^title: Please remove the phone number/)
  assert.match(reasons[4], /^skills: /)
  assert.match(reasons[5], /^description: Please remove the email address/)
  assert.match(reasons[6], /openings/)
  for (const r of Object.values(reasons)) assert.doesNotMatch(r, /9876543210|hr@shop\.in/)
})

test('AC-10, AC-11: job pay pair, ranges and apply by before start', () => {
  const today = indiaToday()
  assert.equal(parseForm(jobForm, { payMinPaise: 500_00, payMaxPaise: 400_00 }).field, 'payMinPaise')
  assert.equal(parseForm(jobForm, { openings: 1001 }).field, 'openings')
  assert.equal(parseForm(jobForm, { experienceMinYears: 51 }).field, 'experienceMinYears')
  assert.equal(parseForm(jobForm, { startDate: addDays(today, 10), applyBy: addDays(today, 20) }).field, 'apply_by')
  assert.equal(parseForm(jobForm, { startDate: addDays(today, 20), applyBy: addDays(today, 10) }).ok, true)
  assert.deepEqual(formErrors(jobScreen, { payMin: '12.5' }, { keys: ['payMin'] }), { payMin: 'Please use whole rupees' })
})

test('AC-12: an edit that leaves an old bad pay pair alone still saves', () => {
  const before = { payMinPaise: 0, payMaxPaise: 100 }
  assert.equal(parseForm(jobForm, { payMinPaise: 0, payMaxPaise: 100, title: 'New title' }, { before }).ok, true)
})

test('profile, sign in, employer and tag forms use the right field codes', () => {
  assert.equal(parseForm(profileForm, { hoursPerWeek: 0 }).field, 'hours_per_week')
  assert.equal(parseForm(profileForm, { newCity: '411001' }).field, 'city')
  assert.equal(parseForm(signInForm, { email: 'x', phone: '9876543210' }).field, 'email')
  assert.deepEqual(parseForm(signInForm, { email: ' A@B.com ', phone: '+91 98765-43210', name: '' }).value, { email: 'a@b.com', phone: '9876543210', name: null })
  assert.equal(parseForm(employerForm, { name: 'Acme', website: 'acme' }).field, 'website')
  assert.equal(parseForm(employerForm, { name: 'Acme', website: 'acme.in' }).value.website, 'https://acme.in')
  assert.equal(newTagLabel('city', 'Pune').ok, true)
  assert.equal(newTagLabel('skill', 'Class 12').ok, true)
})
