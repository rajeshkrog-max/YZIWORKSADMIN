// Spec 0020 (field rules) on the marketplace routes, against the database (PGlite as yzi_app).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { setBirthDate, signInWithGoogle } from './users.js'
import { grantRole } from './admins.js'
import { createTag, listTags } from './tags.js'
import { saveProfile } from './candidateProfile.js'
import { toHttpError } from './errors.js'

const TODAY = '2026-11-30'
const OWNER_EMAIL = 'owner@fr.test'
let t
let n = 0
const uniq = (label) => `${label}${++n}@fr.test`
before(async () => {
  t = await createTestDb()
})
after(async () => {
  await t?.close()
})

const viewerOf = (userId) => resolveViewer(t.prisma, { userId, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER_EMAIL]) })
async function httpError(promise) {
  try {
    await promise
  } catch (err) {
    const mapped = toHttpError(err)
    if (!mapped) throw err
    return mapped
  }
  assert.fail('expected the call to fail')
}
async function person(email, name = 'Asha Rao') {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
  await setBirthDate(t.prisma, await viewerOf(user.id), '1995-06-15', { today: TODAY })
  return user
}

let shared
async function base() {
  if (shared) return shared
  const owner = await person(OWNER_EMAIL)
  const ownerV = await viewerOf(owner.id)
  const admin = await person(uniq('admin'))
  await grantRole(t.prisma, ownerV, { userId: admin.id, role: 'admin' })
  const adminV = await viewerOf(admin.id)
  const pune = await createTag(t.prisma, adminV, { kind: 'city', slug: 'pune', label: 'Pune' })
  const partTime = (await listTags(t.prisma, { kind: 'engagement_type' })).find((x) => x.slug === 'part_time')
  shared = { pune, partTime }
  return shared
}
const profileOf = (b, over = {}) => ({ name: 'Asha Rao', workMode: 'on_site', cityTagId: b.pune.id, engagementTypeTagIds: [b.partTime.id], skillTagIds: [], consentProfile: true, ...over })

test('AC-1, AC-4: digits in a name are refused with the field and a plain message; nothing is saved', async () => {
  const b = await base()
  const v = await viewerOf((await person(uniq('p'))).id)
  const r = await httpError(saveProfile(t.prisma, v, profileOf(b, { name: 'Asha123' }), { today: TODAY }))
  assert.deepEqual(r, { status: 422, body: { error: 'invalid', field: 'name', message: 'Please use letters only in your name' } })
})

test('AC-9, AC-10: a phone in the headline and 99 hours are refused with today\'s field codes', async () => {
  const b = await base()
  const v = await viewerOf((await person(uniq('p'))).id)
  const h = await httpError(saveProfile(t.prisma, v, profileOf(b, { headline: 'Call 98765 43210' }), { today: TODAY }))
  assert.equal(h.body.field, 'headline')
  assert.equal(h.body.message, 'Please remove the phone number')
  const w = await httpError(saveProfile(t.prisma, v, profileOf(b, { hoursPerWeek: 99 }), { today: TODAY }))
  assert.equal(w.body.field, 'hours_per_week')
})

test('AC-5: a phone number typed as a new skill is refused', async () => {
  const b = await base()
  const v = await viewerOf((await person(uniq('p'))).id)
  const r = await httpError(saveProfile(t.prisma, v, profileOf(b, { newSkills: ['9011256256'] }), { today: TODAY }))
  assert.equal(r.body.field, 'skills')
})

test('AC-12: a stored name that predates the rules saves when sent back unchanged, but not when changed', async () => {
  const b = await base()
  // A provider gave this name (Google profile names are not checked on the way in).
  const v = await viewerOf((await person(uniq('legacy'), 'Asha 2')).id)
  const saved = await saveProfile(t.prisma, v, profileOf(b, { name: ' Asha  2 ' }), { today: TODAY })
  assert.equal(saved.user.name, 'Asha 2')
  const r = await httpError(saveProfile(t.prisma, v, { ...profileOf(b, { name: 'Asha 3' }), version: saved.version }, { today: TODAY }))
  assert.equal(r.body.field, 'name')
})
