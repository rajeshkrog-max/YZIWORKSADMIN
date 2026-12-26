// Spec 0008 pure rules: profile ready, input checks, filters, match reasons, HR moves, HR profile view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PROFILE_CONSENT_VERSION } from './consentText.js'
import { currentProfileConsent, isProfileReady, profileMissing, readProfileInput } from './profileRules.js'
import { filtersToQuery, keywordTokens, likeEscape, parseJobFilters } from './jobFilters.js'
import { FINAL_MOVES, STATUS_LABELS, hrMoves, matchReason, placeFits } from './matchRules.js'
import { TRANSITIONS } from './transitions.js'
import { projectProfile } from './projections.js'

const consent = (over = {}) => ({ purpose: 'profile_processing', policyVersion: PROFILE_CONSENT_VERSION, withdrawnAt: null, ...over })
const ready = {
  user: { name: 'Asha Rao' },
  agePass: true,
  profile: { workMode: 'on_site', pinCode: '411001', cityTagId: 'c1' },
  engagementTypeCount: 1,
  consents: [consent()],
}

test('AC-11: a profile is ready only with every needed item, and lists what is missing in a fixed order', () => {
  assert.equal(isProfileReady(ready), true)
  assert.deepEqual(profileMissing({ user: {}, agePass: false, profile: null, consents: [] }), ['name', 'birth_date', 'work_mode', 'pin_code', 'city', 'engagement_type', 'consent'])
  assert.deepEqual(profileMissing({ ...ready, profile: { workMode: 'remote', cityTagId: null } }), [], 'remote needs no city or PIN')
  assert.deepEqual(profileMissing({ ...ready, profile: { workMode: 'hybrid', cityTagId: null } }), ['pin_code', 'city'])
  assert.deepEqual(profileMissing({ ...ready, engagementTypeCount: 0 }), ['engagement_type'])
})

test('AC-7: only the current wording counts; the spec 0007 apply consent does not', () => {
  assert.ok(currentProfileConsent([consent()]))
  assert.equal(currentProfileConsent([consent({ policyVersion: '2026-11-29' })]), null)
  assert.equal(currentProfileConsent([consent({ withdrawnAt: new Date() })]), null)
  assert.equal(currentProfileConsent([consent({ purpose: 'share_with_employers' })]), null)
  assert.deepEqual(profileMissing({ ...ready, consents: [consent({ policyVersion: '2026-11-29' })] }), ['consent'])
})

test('AC-10: profile input is cleaned and each bad field is named', () => {
  const id = '0192f5b0-1111-7aaa-8bbb-123456789abc'
  const ok = readProfileInput({ name: '  Asha   Rao ', workMode: 'on_site', cityTagId: id, engagementTypeTagIds: [id, id], skillTagIds: [], consentProfile: true })
  assert.equal(ok.ok, true)
  assert.equal(ok.value.name, 'Asha Rao')
  assert.deepEqual(ok.value.engagementTypeTagIds, [id], 'duplicates dropped')
  assert.equal(ok.value.availability, 'available_now')
  const cases = [
    [{ workMode: 'office' }, 'work_mode'],
    [{ cityTagId: 'pune' }, 'city'],
    [{ engagementTypeTagIds: 'x' }, 'engagement_type'],
    [{ skillTagIds: Array(31).fill(id) }, 'skills'],
    [{ availability: 'available_from' }, 'available_from'],
    [{ hoursPerWeek: 100 }, 'hours_per_week'],
    [{ expectedPayPaise: 50000 }, 'expected_pay'],
    [{ birthDate: '12/03/2000' }, 'birth_date'],
    [{ headline: 'x'.repeat(121) }, 'headline'],
  ]
  for (const [body, field] of cases) assert.deepEqual(readProfileInput(body), { ok: false, field }, JSON.stringify(body))
})

test('AC-4: keyword tokens are trimmed, at most five, two letters or more, never only stars', () => {
  assert.deepEqual(keywordTokens('  store   cashier '), ['store', 'cashier'])
  assert.deepEqual(keywordTokens('a ** b cd ef gh ij kl mn'), ['cd', 'ef', 'gh', 'ij', 'kl'])
  assert.deepEqual(keywordTokens('********'), [])
  assert.equal(likeEscape('50%_off\\'), '50\\%\\_off\\\\')
})

test('AC-3, AC-5, AC-6: filters parse, validate and round trip through the address', () => {
  const p = (s) => parseJobFilters(new URLSearchParams(s))
  const r = p('q=cashier&type=full_time&city=pune&mode=on_site&skill=billing&skill=billing&skill=sales&pay=500&unit=day&for=me')
  assert.equal(r.ok, true)
  assert.deepEqual(r.filters.skills, ['billing', 'sales'])
  assert.equal(r.filters.payMinPaise, 50000)
  assert.equal(r.filters.forMe, true)
  assert.deepEqual(p('pay=500'), { ok: false, field: 'unit' })
  assert.deepEqual(p('unit=day'), { ok: false, field: 'pay' })
  assert.deepEqual(p('pay=0&unit=day'), { ok: false, field: 'pay' })
  assert.deepEqual(p('pay=500&unit=fortnight'), { ok: false, field: 'unit' })
  assert.deepEqual(p('mode=office'), { ok: false, field: 'mode' })
  assert.deepEqual(p('city=Pune City'), { ok: false, field: 'city' })
  assert.deepEqual(p('skill=a&skill=b&skill=c&skill=d&skill=e&skill=f'), { ok: false, field: 'skill' })
  assert.deepEqual(p('for=you'), { ok: false, field: 'for' })
  const q = filtersToQuery({ q: 'cashier', city: 'pune', skills: ['billing', 'sales'], pay: 500, unit: 'day', forMe: true })
  assert.equal(q, 'q=cashier&city=pune&skill=billing&skill=sales&pay=500&unit=day&for=me')
  assert.equal(p(q).ok, true)
})

test('AC-14: place fits and the reason format', () => {
  const pune = { workMode: 'on_site', cityTagId: 'pune' }
  const table = [
    [{ jobWorkMode: 'on_site', jobCityTagId: 'pune' }, pune, true],
    [{ jobWorkMode: 'on_site', jobCityTagId: 'delhi' }, pune, false],
    [{ jobWorkMode: 'remote', jobCityTagId: null }, pune, true],
    [{ jobWorkMode: 'any', jobCityTagId: 'delhi' }, pune, true],
    [{ jobWorkMode: 'hybrid', jobCityTagId: 'delhi' }, { workMode: 'any', cityTagId: 'pune' }, true],
    [{ jobWorkMode: 'on_site', jobCityTagId: 'pune' }, { workMode: 'remote', cityTagId: null }, false],
    [{ jobWorkMode: 'any', jobCityTagId: null }, { workMode: 'remote', cityTagId: null }, true],
    [{ jobWorkMode: 'on_site', jobCityTagId: null }, pune, false],
  ]
  for (const [job, profile, want] of table) assert.equal(placeFits(job, profile), want, JSON.stringify([job, profile]))
  assert.equal(matchReason({ typeLabel: 'Part time', jobWorkMode: 'on_site', cityLabel: 'Pune', sharedSkills: 2 }), 'Matches: Part time, Pune, 2 skills')
  assert.equal(matchReason({ typeLabel: 'Part time', jobWorkMode: 'on_site', cityLabel: 'Pune', sharedSkills: 1 }), 'Matches: Part time, Pune, 1 skill')
  assert.equal(matchReason({ typeLabel: 'Freelance', jobWorkMode: 'remote', cityLabel: 'Pune', sharedSkills: 0 }), 'Matches: Freelance, Remote')
})

test('AC-18: HR moves follow the state machine, without hand off or withdraw', () => {
  assert.deepEqual(hrMoves(TRANSITIONS, 'applied'), ['shortlisted', 'rejected'])
  assert.deepEqual(hrMoves(TRANSITIONS, 'shortlisted'), ['interviewing', 'rejected'])
  assert.deepEqual(hrMoves(TRANSITIONS, 'interviewing'), ['selected', 'rejected'])
  assert.deepEqual(hrMoves(TRANSITIONS, 'rejected'), [])
  assert.deepEqual(FINAL_MOVES, ['selected', 'rejected'])
  assert.equal(STATUS_LABELS.submitted_to_employer, 'Shortlisted')
  assert.equal(STATUS_LABELS.rejected, 'Not selected')
})

test('AC-19: HR sees an applicant profile only with current consent, and never birth date or about', () => {
  const row = {
    id: 'p1', userId: 'u1', headline: 'Cashier', about: 'secret', workMode: 'on_site', availability: 'available_now',
    resumeFileId: 'f1', cityTag: { id: 'c', slug: 'pune', label: 'Pune' },
    tags: [{ tag: { id: 's', slug: 'billing', label: 'Billing', kind: 'skill' } }, { tag: { id: 't', slug: 'part_time', label: 'Part time', kind: 'engagement_type' } }],
    user: { id: 'u1', birthDate: '2000-01-01', consents: [consent()] },
  }
  const hr = { userId: 'h', canManageJobs: true, isHr: true }
  const view = projectProfile(row, hr, 'hr_applicant')
  assert.equal(view.headline, 'Cashier')
  assert.equal(view.hasResume, true)
  assert.deepEqual(view.skills.map((s) => s.label), ['Billing'])
  assert.equal(view.about, undefined)
  assert.equal(JSON.stringify(view).includes('2000-01-01'), false)
  assert.equal(projectProfile({ ...row, user: { ...row.user, consents: [] } }, hr, 'hr_applicant'), null)
  assert.equal(projectProfile({ ...row, user: { ...row.user, erasureRequestedAt: new Date() } }, hr, 'hr_applicant'), null)
  assert.equal(projectProfile(row, { userId: 'x' }, 'hr_applicant'), null)
})
