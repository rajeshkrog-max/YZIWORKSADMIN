// Spec 0010: seeded cities, cities and skills typed by HR and candidates, and Find Work's filter lists.
// Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { signInWithGoogle } from './users.js'
import { grantRole } from './admins.js'
import { listTags } from './tags.js'
import { createJob, updateJob } from './jobs.js'
import { saveProfile } from './candidateProfile.js'
import { listPublicTags } from './publicTags.js'
import { toHttpError } from './errors.js'
import { INDIAN_CITIES } from '../../netlify/lib/marketplace/indianCities.js'
import { tagSlug } from '../../netlify/lib/marketplace/names.js'

const TODAY = '2026-12-05'
const OWNER = 'owner@cities.test'
let t
let n = 0
const uniq = (l) => `${l}${++n}@cities.test`
before(async () => {
  t = await createTestDb({ seededCities: true })
})
after(async () => {
  await t?.close()
})
const viewerOf = (id) => resolveViewer(t.prisma, { userId: id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) })
async function httpError(p) {
  try {
    await p
  } catch (err) {
    const m = toHttpError(err)
    if (!m) throw err
    return m
  }
  assert.fail('expected the call to fail')
}
async function person(email, name = 'Asha') {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
  return user
}
let s
async function setup() {
  if (s) return s
  const owner = await person(OWNER)
  const ownerV = await viewerOf(owner.id)
  const hrUser = await person(uniq('hr'), 'Hema HR')
  await grantRole(t.prisma, ownerV, { userId: hrUser.id, role: 'hr' })
  const hr = await viewerOf(hrUser.id)
  const types = await listTags(t.prisma, { kind: 'engagement_type' })
  const fullTime = types.find((x) => x.slug === 'full_time')
  s = { hr, fullTime }
  return s
}
const cityNamed = async (label) => (await listTags(t.prisma, { kind: 'city' })).find((c) => c.label === label)

test('spec 0010 AC-1: the seed list is clean and a fresh database has every seeded city with its state', async () => {
  const slugs = INDIAN_CITIES.map(([label]) => tagSlug(label))
  assert.equal(new Set(slugs).size, slugs.length, 'no two cities share a slug')
  assert.ok(INDIAN_CITIES.every(([label, state]) => label.length >= 2 && state.length >= 2))
  const cities = await listTags(t.prisma, { kind: 'city' })
  assert.equal(cities.length, INDIAN_CITIES.length)
  assert.equal((await cityNamed('Pune')).state, 'Maharashtra')
  assert.equal((await cityNamed('Guwahati')).state, 'Assam')
})

test('spec 0011 AC-3: HR adds an on site job in a seeded city, and typed newCities are refused', async () => {
  const { hr, fullTime } = await setup()
  const base = { companyName: 'City Co', description: 'x', engagementTypeTagId: fullTime.id, workMode: 'on_site' }
  const indore = await cityNamed('Indore')
  const seeded = await createJob(t.prisma, hr, { ...base, title: 'Packer', cityTagId: indore.id }, { today: TODAY })
  assert.equal(seeded.city?.label ?? seeded.cityLabel, 'Indore')
  const refused = await httpError(createJob(t.prisma, hr, { ...base, title: 'Driver', newCities: ['Chakan'] }, { today: TODAY }))
  assert.equal(refused.status, 422)
  assert.equal(refused.body.field, 'new_cities')
  assert.equal(refused.body.message, 'Please reload the page and try again.')
  assert.equal(await cityNamed('Chakan'), undefined)
})

test('spec 0011 AC-3: Edit job sets an existing city and adds new skills; typed newCities are refused', async () => {
  const { hr, fullTime } = await setup()
  const job = await createJob(t.prisma, hr, { title: 'Cook', companyName: 'Edit Co', description: 'x', engagementTypeTagId: fullTime.id, workMode: 'remote', newSkills: ['Tandoor'] }, { today: TODAY })
  const pune = await cityNamed('Pune')
  const edited = await updateJob(t.prisma, hr, { ref: job.ref, version: job.version, data: { workMode: 'on_site', cityTagId: pune.id, newSkills: ['Bulk cooking'] } }, { today: TODAY })
  assert.equal(edited.city?.label ?? edited.cityLabel, 'Pune')
  assert.deepEqual((edited.skills ?? []).map((x) => x.label ?? x).sort(), ['Bulk cooking', 'Tandoor'])
  assert.match(edited.slug, /pune/)
  assert.equal((await httpError(updateJob(t.prisma, hr, { ref: edited.ref, version: edited.version, data: { newCities: ['Lonavala'] } }, { today: TODAY }))).body.field, 'new_cities')
})

test('spec 0011 AC-3, AC-4: a candidate picks a seeded city with a PIN and adds new skills; typed newCity is refused', async () => {
  const { fullTime } = await setup()
  const cand = await viewerOf((await person(uniq('cand'), 'Ravi')).id)
  const body = { name: 'Ravi', birthDate: '1999-01-01', workMode: 'on_site', engagementTypeTagIds: [fullTime.id], skillTagIds: [], availability: 'available_now', consentProfile: true }
  const refused = await httpError(saveProfile(t.prisma, cand, { ...body, newCity: 'Talegaon' }, { today: TODAY }))
  assert.equal(refused.status, 422)
  assert.equal(refused.body.field, 'new_cities')
  assert.equal(refused.body.message, 'Please reload the page and try again.')
  const nagpur = await cityNamed('Nagpur')
  const saved = await saveProfile(t.prisma, cand, { ...body, cityTagId: nagpur.id, pinCode: '440001', newSkills: ['Forklift', 'Forklift', 'Stock taking'] }, { today: TODAY })
  assert.equal(saved.ready, true)
  assert.equal(saved.profile.city.label, 'Nagpur')
  assert.deepEqual(saved.profile.skills.map((x) => x.label).sort(), ['Forklift', 'Stock taking'])
  assert.equal((await httpError(saveProfile(t.prisma, cand, { ...body, version: saved.version, cityTagId: nagpur.id, pinCode: '440001', newSkills: ['a', 'b', 'c', 'd', 'e', 'f'] }, { today: TODAY }))).body.field, 'new_tags')
})

test('spec 0010 AC-4: Find Work lists only cities and skills on public jobs; the profile still gets every city', async () => {
  const { hr, fullTime } = await setup()
  const guest = { userId: null }
  const before = await listPublicTags(t.prisma, guest, { kind: 'city', scope: 'jobs' })
  const job = await createJob(t.prisma, hr, { title: 'Public picker', companyName: 'Board Co', description: 'x', engagementTypeTagId: fullTime.id, workMode: 'on_site', cityTagId: (await cityNamed('Kochi')).id, pinCode: '682001', newSkills: ['Picking'], visible: true }, { today: TODAY })
  const cities = (await listPublicTags(t.prisma, guest, { kind: 'city', scope: 'jobs' })).map((c) => c.label)
  assert.ok(cities.includes('Kochi') && cities.length === before.length + 1, 'only cities with public jobs')
  assert.ok(!cities.includes('Guwahati'))
  assert.ok((await listPublicTags(t.prisma, guest, { kind: 'skill', scope: 'jobs' })).some((x) => x.label === 'Picking'))
  assert.equal((await listPublicTags(t.prisma, guest, { kind: 'city', limit: 500 })).length, (await listTags(t.prisma, { kind: 'city' })).length, 'the profile form gets every active city')
  assert.ok(job.ref)
})
