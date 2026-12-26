import test from 'node:test'
import assert from 'node:assert/strict'
import { scorePerson } from './shortlist.js'

const NOW = new Date('2027-01-10T00:00:00Z')
const job = { workMode: 'on_site', cityTagId: 'pune', engagementTypeTagId: 'pt', skillTagIds: ['a', 'b', 'c'], startDate: '2027-01-15' }
const person = (over = {}) => ({
  workMode: 'on_site', cityTagId: 'pune', typeTagIds: ['pt'], skillTagIds: ['a', 'b'], availability: 'available_now',
  availabilityUpdatedAt: '2027-01-05T00:00:00Z', assessmentScore: 80, labels: { city: 'Pune', types: { pt: 'Part time' }, skills: { a: 'Billing', b: 'Tally' } }, ...over,
})

test('a full match scores high and every reason is stated', () => {
  const r = scorePerson(job, person(), { now: NOW })
  assert.equal(r.include, true)
  assert.equal(r.score, 30 + 20 + 20 + 10 + 5 + 8)
  assert.deepEqual(r.reasons, ['Wants Part time', 'Lives in Pune', '2 of 3 skills: Billing, Tally', 'Available now', 'Check score 80'])
})

test('hard rules drop people: not available, and a place that does not fit', () => {
  assert.deepEqual(scorePerson(job, person({ availability: 'not_available' }), { now: NOW }), { include: false, why: 'not_available' })
  assert.equal(scorePerson(job, person({ cityTagId: 'delhi' }), { now: NOW }).why, 'place')
  assert.equal(scorePerson({ ...job, workMode: 'remote' }, person({ cityTagId: 'delhi', workMode: 'remote' }), { now: NOW }).include, true)
})

test('stale availability loses its freshness points and says so; a later start date is "free by start"', () => {
  const stale = scorePerson(job, person({ availabilityUpdatedAt: '2026-11-01T00:00:00Z' }), { now: NOW })
  assert.ok(stale.reasons.includes('Availability not confirmed lately'))
  const fresh = scorePerson(job, person(), { now: NOW })
  assert.equal(fresh.score - stale.score, 5)
  const soon = scorePerson(job, person({ availability: 'available_from', availableFrom: '2027-01-18' }), { now: NOW })
  assert.ok(soon.reasons.includes('Free by the start date'))
  const late = scorePerson(job, person({ availability: 'available_from', availableFrom: '2027-03-01' }), { now: NOW })
  assert.ok(!late.reasons.includes('Free by the start date'))
})

test('the score never passes 100 and skills are capped', () => {
  const many = { ...job, skillTagIds: ['a', 'b', 'c', 'd', 'e'] }
  const r = scorePerson(many, person({ skillTagIds: ['a', 'b', 'c', 'd', 'e'], assessmentScore: 100 }), { now: NOW })
  assert.ok(r.score <= 100)
  assert.equal(r.score, 100, 'the parts add to 105 and are capped')
})
