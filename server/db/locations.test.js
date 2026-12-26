// Spec 0011: PIN code directory, official urban localbodies, state-scoped town lists, PIN lookup rule,
// PIN-vs-city state validation, and privacy (public_jobs never exposes pin_code).
// Run: node --test server/db/locations.test.js
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createTestDb } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { signInWithGoogle } from './users.js'
import { grantRole } from './admins.js'
import { listTags } from './tags.js'
import { listCitiesByState, listStates, lookupPin, validatePinWithCity } from './locations.js'
import { saveProfile } from './candidateProfile.js'
import { createJob, getJobForHr, listApplicantsForHr, updateJob } from './jobs.js'
import { importJobs } from './jobImports.js'
import { draftFromJd } from './intake.js'
import { createCityEntry, listCityEntries, mergeCities, renameCity, setCityState } from './tagLists.js'
import { apply } from './applications.js'
import { getPublicJob } from './publicJobs.js'
import { toHttpError } from './errors.js'
import { INDIAN_CITIES } from '../../netlify/lib/marketplace/indianCities.js'
import { INDIAN_STATES, canonicalState } from '../../netlify/lib/marketplace/indianStates.js'
import { isPersonalField } from '../../netlify/lib/marketplace/personalFields.js'
import { suggestCityForPin } from '../../netlify/lib/marketplace/placeNames.js'

const TODAY = '2026-12-26'
const OWNER = 'owner@locations.test'
let t
let s
let n = 0
const uniq = (p) => `${p}${++n}@locations.test`

before(async () => {
  t = await createTestDb({ seededLocations: true })
})
after(async () => {
  await t?.close()
})

const viewerOf = (id) => resolveViewer(t.prisma, { userId: id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) })
async function person(email, name = 'Asha Rao') {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
  return user
}
async function setup() {
  if (s) return s
  const owner = await person(OWNER)
  const ownerV = await viewerOf(owner.id)
  const hrUser = await person(uniq('hr'), 'Hema HR')
  await grantRole(t.prisma, ownerV, { userId: hrUser.id, role: 'hr' })
  const hr = await viewerOf(hrUser.id)
  const types = await listTags(t.prisma, { kind: 'engagement_type' })
  const fullTime = types.find((x) => x.slug === 'full_time')
  s = { ownerV, hr, fullTime }
  return s
}
async function httpError(p) {
  try {
    await p
  } catch (err) {
    const m = toHttpError(err)
    if (!m) throw err
    return m
  }
  assert.fail('expected call to fail')
}

test('seeded locations: all 36 states/UTs, all 220 seeded cities preserved, thousands of ULBs and PINs loaded', async () => {
  const states = listStates()
  assert.equal(states.length, 36)
  assert.equal(canonicalState('THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU'), 'Dadra and Nagar Haveli and Daman and Diu')
  assert.equal(canonicalState('ORISSA'), 'Odisha')
  assert.equal(canonicalState('NA'), null)

  const cityCount = await t.prisma.tag.count({ where: { kind: 'city', active: true } })
  assert.ok(cityCount > 4500, `expected > 4500 towns, got ${cityCount}`)
  const seededPune = await t.prisma.tag.findUnique({ where: { kind_slug: { kind: 'city', slug: 'pune' } } })
  assert.ok(seededPune && seededPune.state === 'Maharashtra' && seededPune.sourceCode, 'Pune kept slug and got LGD code')

  const seededBengaluru = await t.prisma.tag.findUnique({ where: { kind_slug: { kind: 'city', slug: 'bengaluru' } } })
  assert.ok(seededBengaluru && seededBengaluru.state === 'Karnataka', 'Standalone Bengaluru preserved')
  assert.ok(seededBengaluru.searchAliases.includes('bangalore'))

  // Every single one of the 220 seeded cities exists
  const allCities = await t.prisma.tag.findMany({ where: { kind: 'city' }, select: { label: true, state: true } })
  for (const [label, state] of INDIAN_CITIES) {
    assert.ok(allCities.some((c) => c.label === label && c.state === state), `Missing seeded city: ${label}, ${state}`)
  }

  const pinCount = await t.prisma.postalCode.count()
  assert.ok(pinCount > 20000, `expected > 20000 postal_code rows, got ${pinCount}`)
})

test('listCitiesByState: returns active towns for a canonical state and rejects unknown states', async () => {
  const mh = await listCitiesByState(t.prisma, 'Maharashtra')
  assert.ok(mh.length > 200)
  assert.ok(mh.some((c) => c.label === 'Mumbai' && c.aliases.includes('bombay')))
  assert.equal((await httpError(listCitiesByState(t.prisma, 'Narnia'))).status, 422)
})

test('lookupPin: valid single-state PIN, multi-state PIN, unknown PIN (404), malformed PIN (422)', async () => {
  const pune = await lookupPin(t.prisma, '411001')
  assert.equal(pune.pin, '411001')
  assert.ok(pune.places.some((p) => p.state === 'Maharashtra'))
  assert.equal(pune.suggestedCity?.label, 'Pune')

  const multi = await lookupPin(t.prisma, '506003')
  const multiStates = [...new Set(multi.places.map((p) => p.state))]
  assert.ok(multiStates.length >= 2, `expected multi-state PIN, got ${multiStates}`)
  assert.equal(multi.suggestedCity, null, 'multi-state PIN does not guess a city')

  assert.equal((await httpError(lookupPin(t.prisma, '999998'))).status, 404)
  assert.equal((await httpError(lookupPin(t.prisma, '012345'))).status, 422)
  assert.equal((await httpError(lookupPin(t.prisma, '4110'))).status, 422)
})

test('suggestCityForPin: prefers unique office match, falls back to unique district match, else null', () => {
  const cities = [
    { id: '1', label: 'Pune', searchAliases: ['poona'] },
    { id: '2', label: 'Pimpri-Chinchwad', searchAliases: [] },
  ]
  assert.equal(suggestCityForPin({ pinRows: [{ district: 'Pune', officeNames: ['Pimpri-Chinchwad S.O'] }], stateCities: cities })?.id, '2')
  assert.equal(suggestCityForPin({ pinRows: [{ district: 'Pune', officeNames: ['Unknown Village B.O'] }], stateCities: cities })?.id, '1')
  assert.equal(suggestCityForPin({ pinRows: [{ district: 'Pune', officeNames: ['Pune H.O', 'Pimpri-Chinchwad S.O'] }], stateCities: cities })?.id, '1')
  assert.equal(suggestCityForPin({ pinRows: [{ district: 'Nowhere', officeNames: ['Alpha B.O'] }], stateCities: cities }), null)
})

test('PIN validation, privacy in public_jobs, and HR visibility on jobs and applicants', async () => {
  assert.equal(isPersonalField('candidate_profile', 'pinCode'), true, 'candidate PIN is masked in activity log')
  const { hr, fullTime } = await setup()
  const pune = await t.prisma.tag.findUnique({ where: { kind_slug: { kind: 'city', slug: 'pune' } } })
  const jaipur = await t.prisma.tag.findUnique({ where: { kind_slug: { kind: 'city', slug: 'jaipur' } } })

  // Mismatched PIN state rejected
  const mismatch = await httpError(validatePinWithCity(t.prisma, { pinCode: '411001', cityTag: jaipur }))
  assert.equal(mismatch.status, 422)
  assert.equal(mismatch.body.field, 'pin_code')

  // Candidate saves profile with matching PIN
  const candUser = await person(uniq('cand'), 'Meera Patil')
  const cand = await viewerOf(candUser.id)
  const saved = await saveProfile(
    t.prisma,
    cand,
    {
      name: 'Meera Patil',
      birthDate: '1999-05-10',
      workMode: 'on_site',
      cityTagId: pune.id,
      pinCode: '411001',
      engagementTypeTagIds: [fullTime.id],
      skillTagIds: [],
      availability: 'available_now',
      consentProfile: true,
    },
    { today: TODAY },
  )
  assert.equal(saved.profile.pinCode, '411001')
  assert.equal(saved.profile.city.state, 'Maharashtra')

  // Activity log never stores the candidate's PIN value
  const logs = await t.prisma.activityLog.findMany({ where: { entityType: 'candidate_profile', field: 'pin_code' } })
  for (const log of logs) {
    assert.equal(log.oldValue, null)
    assert.equal(log.newValue, null)
  }

  // HR creates a visible job with a PIN; HR sees it, guest public_jobs NEVER exposes it
  const job = await createJob(
    t.prisma,
    hr,
    {
      title: 'Store Executive',
      companyName: 'Pin Corp',
      description: 'Counter work in Pune.',
      engagementTypeTagId: fullTime.id,
      workMode: 'on_site',
      cityTagId: pune.id,
      pinCode: '411001',
      visible: true,
    },
    { today: TODAY },
  )
  assert.equal((await getJobForHr(t.prisma, hr, job.ref, { today: TODAY })).pinCode, '411001')
  const guestJob = await getPublicJob(t.prisma, job.ref, { today: TODAY })
  assert.equal('pinCode' in guestJob, false)
  assert.equal('pin_code' in guestJob, false)

  // Candidate applies and HR sees the candidate's PIN on the applicant card
  await apply(t.prisma, cand, { ref: job.ref })
  const applicants = await listApplicantsForHr(t.prisma, hr, { ref: job.ref })
  assert.equal(applicants.items[0]?.profile?.pinCode, '411001')

  // Non-remote Visible without PIN is refused (AC-5)
  const noPin = await httpError(
    createJob(
      t.prisma,
      hr,
      { title: 'No Pin Visible', companyName: 'Pin Corp', description: 'Work', engagementTypeTagId: fullTime.id, workMode: 'on_site', cityTagId: pune.id, visible: true },
      { today: TODAY },
    ),
  )
  assert.equal(noPin.status, 422)
  assert.equal(noPin.body.error, 'pin_required')

  const hidden = await createJob(
    t.prisma,
    hr,
    { title: 'Draft Hidden', companyName: 'Pin Corp', description: 'Work', engagementTypeTagId: fullTime.id, workMode: 'on_site', cityTagId: pune.id, visible: false },
    { today: TODAY },
  )
  assert.equal((await httpError(updateJob(t.prisma, hr, { ref: hidden.ref, version: hidden.version, data: { visible: true } }, { today: TODAY }))).body.error, 'pin_required')
})

test('CSV import supports pincode/state, fills empty city from PIN, and rejects unknown/clashing/new cities', async () => {
  const { hr } = await setup()
  const csv = [
    'title,company_name,description,engagement_type,work_mode,city,pincode,state',
    'Cashier,PinMart,Counter billing,Full time,On site,,411001,',
    'AliasRole,PinMart,Front desk,Full time,On site,Bombay,400001,Maharashtra',
    'BadPin,PinMart,Pack items,Full time,On site,Pune,999998,',
    'ClashPin,PinMart,Load boxes,Full time,On site,Jaipur,411001,',
    'NewCity,PinMart,Drive van,Full time,On site,FakeTownXYZ,,',
  ].join('\n')
  const res = await importJobs(t.prisma, hr, { fileName: 'pins.csv', buffer: Buffer.from(csv) })
  assert.deepEqual({ imported: res.imported, failed: res.failed, rowCount: res.rowCount }, { imported: 2, failed: 3, rowCount: 5 })
  const rows = await t.prisma.opportunity.findMany({ where: { importRunId: res.runId }, include: { cityTag: true } })
  const byTitle = Object.fromEntries(rows.map((r) => [r.title, r]))
  assert.equal(byTitle.Cashier.cityTag?.label, 'Pune')
  assert.equal(byTitle.Cashier.pinCode, '411001')
  assert.equal(byTitle.AliasRole.cityTag?.label, 'Mumbai')
  assert.equal(byTitle.AliasRole.pinCode, '400001')
})

test('JD intake keeps verified PIN from doc text and clears clashing PIN', async () => {
  const { hr } = await setup()
  const storage = { bucket: 'test', put: async () => {}, remove: async () => {}, get: async () => Buffer.alloc(0) }
  const ok = await draftFromJd(
    t.prisma,
    hr,
    { text: 'Hiring cashier in Pune 411 001 full time.' },
    {
      storage,
      today: TODAY,
      llmCall: async () => ({ title: 'Cashier', companyName: 'JD Co', description: 'Billing', engagementType: 'Full time', workMode: 'on_site', city: 'Pune', pincode: '411001', skills: [], notes: [] }),
    },
  )
  assert.equal(ok.draft.pinCode, '411001')
  assert.equal(ok.matches.cityState, 'Maharashtra')
  assert.equal(ok.matches.cityNew, null)

  const clash = await draftFromJd(
    t.prisma,
    hr,
    { text: 'Hiring cashier in Jaipur 411001 full time.' },
    {
      storage,
      today: TODAY,
      llmCall: async () => ({ title: 'Cashier', companyName: 'JD Co', description: 'Billing', engagementType: 'Full time', workMode: 'on_site', city: 'Jaipur', pincode: '411001', skills: [], notes: [] }),
    },
  )
  assert.equal(clash.draft.pinCode, null)
  assert.match(clash.notes.join(' '), /does not match/i)
})

test('HR Lists for cities: add missing town, no_state view, set state, rename, merge & duplicate conflict', async () => {
  const { hr, fullTime } = await setup()
  const orphan = await t.prisma.tag.create({ data: { kind: 'city', slug: 'orphan_town_test', label: 'OrphanTown', state: null, active: true } })
  const noState = await listCityEntries(t.prisma, hr, { view: 'no_state' })
  assert.ok(noState.items.some((c) => c.id === orphan.id))

  const withState = await setCityState(t.prisma, hr, { id: orphan.id, state: 'Maharashtra' })
  assert.equal(withState.state, 'Maharashtra')
  assert.equal((await httpError(setCityState(t.prisma, hr, { id: orphan.id, state: 'Gujarat' }))).status, 422)

  const added = await createCityEntry(t.prisma, hr, { label: 'HinjewadiPhaseOne', state: 'Maharashtra' })
  assert.equal(added.state, 'Maharashtra')
  assert.equal((await httpError(createCityEntry(t.prisma, hr, { label: 'HinjewadiPhaseOne', state: 'Maharashtra' }))).status, 409)

  const renamed = await renameCity(t.prisma, hr, { id: added.id, label: 'HinjewadiPhaseTwo' })
  assert.ok(renamed.aliases.includes('hinjewadiphaseone'))

  // Merge conflict when both cities have the same live job (company + title)
  await createJob(t.prisma, hr, { title: 'MergeRole', companyName: 'MergeCo', description: 'x', engagementTypeTagId: fullTime.id, workMode: 'on_site', cityTagId: orphan.id }, { today: TODAY })
  await createJob(t.prisma, hr, { title: 'MergeRole', companyName: 'MergeCo', description: 'x', engagementTypeTagId: fullTime.id, workMode: 'on_site', cityTagId: renamed.id }, { today: TODAY })
  const conflict = await httpError(mergeCities(t.prisma, hr, { fromId: renamed.id, intoId: orphan.id }))
  assert.equal(conflict.status, 409)
  assert.equal(conflict.body.error, 'merge_conflict')
  assert.equal(conflict.body.refs.length, 2)

  // Clean merge succeeds when no live duplicate exists
  const cleanTarget = await createCityEntry(t.prisma, hr, { label: 'CleanTargetTown', state: 'Maharashtra' })
  const merged = await mergeCities(t.prisma, hr, { fromId: renamed.id, intoId: cleanTarget.id })
  assert.equal(merged.moved.jobs, 1)
  assert.equal((await t.prisma.tag.findUnique({ where: { id: renamed.id } })).mergedIntoId, cleanTarget.id)
})
