// Scope 34: a candidate keeps availability current in one tap.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { addDays, indiaToday } from '../../netlify/lib/fields/dates.js'

// Spec 0020 (AC-11): available from is today to a year ahead.
const SOON = addDays(indiaToday(), 30)

let app
before(async () => {
  app = await startTestApp()
})
after(async () => app?.close())

test('availability: set in one call, remembered, and "still right" moves the date', async () => {
  const c = await app.candidate('avail@x.test')
  await app.prisma.candidateProfile.update({ where: { id: c.profileId }, data: { availabilityUpdatedAt: new Date('2026-01-01T00:00:00Z') } })
  const first = await c.get('/me/availability')
  assert.equal(first.status, 200)
  assert.equal(first.body.availability.stale, true)

  const again = await c.put('/me/availability', { availability: first.body.availability.availability })
  assert.equal(again.status, 200)
  assert.equal(again.body.availability.stale, false)

  const later = await c.put('/me/availability', { availability: 'available_from', availableFrom: SOON })
  assert.deepEqual([later.body.availability.availability, later.body.availability.availableFrom], ['available_from', SOON])
  const off = await c.put('/me/availability', { availability: 'not_available', availableFrom: SOON })
  assert.equal(off.body.availability.availableFrom, null)
})

test('availability: bad input, no profile and signed out are refused', async () => {
  const c = await app.candidate('avail-bad@x.test')
  assert.equal((await c.put('/me/availability', { availability: 'sometimes' })).status, 422)
  assert.equal((await c.put('/me/availability', { availability: 'available_from', availableFrom: '2001-01-01' })).body.field, 'available_from')
  assert.equal((await c.put('/me/availability', { availability: 'available_from', availableFrom: '2099-02-31' })).status, 422)

  const fresh = await app.signIn('no-profile@x.test')
  assert.equal((await fresh.get('/me/availability')).body.availability, null)
  assert.equal((await fresh.put('/me/availability', { availability: 'available_now' })).body.error, 'profile_required')
  assert.equal((await app.guest('/me/availability')).status, 401)
})
