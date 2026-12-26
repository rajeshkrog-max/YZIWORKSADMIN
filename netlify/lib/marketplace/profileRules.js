// Candidate profile rules (spec 0008, AC-10, AC-11). Pure and browser safe: the server and the
// profile page use the same ready rule, the same missing codes and the same field checks.
import { PROFILE_CONSENT_VERSION } from './consentText.js'
import { cleanBlock, cleanLine } from './names.js'

/** The missing codes, in the order the form shows them (AC-11, spec 0011 AC-4). */
export const MISSING_CODES = ['name', 'birth_date', 'work_mode', 'pin_code', 'city', 'engagement_type', 'consent']

export const WORK_MODES = ['on_site', 'remote', 'hybrid', 'any']
export const AVAILABILITY = ['available_now', 'available_from', 'not_available']
export const PAY_UNITS = ['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift']
export const PROFILE_LIMITS = { name: 120, headline: 120, about: 2000, skills: 30, engagementTypes: 10, hoursPerWeek: [1, 84], payRupees: 10_000_000 }

/** The active profile_processing consent at the current wording, or null (AC-7). */
export function currentProfileConsent(consents, version = PROFILE_CONSENT_VERSION) {
  return (consents ?? []).find((c) => c.purpose === 'profile_processing' && !c.withdrawnAt && c.policyVersion === version) ?? null
}

/**
 * What still stops this person applying (AC-11). Input is plain data so the server and tests agree:
 *   user: { name, birthDate }   agePass: the age rule result (birth date 18+, or the legacy Sera proof)
 *   profile: { workMode, cityTagId } or null   engagementTypeCount: wanted types on the profile
 *   consents: the user's consent rows
 */
export function profileMissing({ user, agePass, profile, engagementTypeCount = 0, consents }) {
  const missing = []
  if (!cleanLine(user?.name)) missing.push('name')
  if (!agePass) missing.push('birth_date')
  if (!profile?.workMode) missing.push('work_mode')
  if (profile?.workMode !== 'remote' && !profile?.pinCode) missing.push('pin_code')
  if (profile?.workMode !== 'remote' && !profile?.cityTagId) missing.push('city')
  if (!(engagementTypeCount > 0)) missing.push('engagement_type')
  if (!currentProfileConsent(consents)) missing.push('consent')
  return missing
}

export const isProfileReady = (input) => profileMissing(input).length === 0

const DATE = /^\d{4}-\d{2}-\d{2}$/
const isUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi

/**
 * Checks and cleans a profile save body (AC-10). → { ok: true, value } or { ok: false, field }.
 * Tag ids are only shape checked here; the repository checks they are active tags of the right kind.
 */
export function readProfileInput(body) {
  const b = body && typeof body === 'object' ? body : {}
  const bad = (field) => ({ ok: false, field })
  const name = cleanLine(b.name).slice(0, PROFILE_LIMITS.name + 1)
  if (name.length > PROFILE_LIMITS.name) return bad('name')
  const headline = cleanLine(b.headline)
  if (headline.length > PROFILE_LIMITS.headline) return bad('headline')
  const about = cleanBlock(b.about)
  if (about.length > PROFILE_LIMITS.about) return bad('about')
  let birthDate = null
  if (b.birthDate != null && b.birthDate !== '') {
    if (typeof b.birthDate !== 'string' || !DATE.test(b.birthDate) || Number.isNaN(Date.parse(`${b.birthDate}T00:00:00Z`))) return bad('birth_date')
    birthDate = b.birthDate
  }
  const workMode = b.workMode == null || b.workMode === '' ? null : b.workMode
  if (workMode != null && !WORK_MODES.includes(workMode)) return bad('work_mode')
  const cityTagId = b.cityTagId == null || b.cityTagId === '' ? null : b.cityTagId
  if (cityTagId != null && !isUuid(cityTagId)) return bad('city')
  let pinCode = null
  if (b.pinCode != null && String(b.pinCode).trim() !== '') {
    const p = String(b.pinCode).replace(/\s/g, '')
    if (!/^[1-9][0-9]{5}$/.test(p)) return bad('pin_code')
    pinCode = p
  }
  const ids = (v, max) => {
    if (v == null) return []
    if (!Array.isArray(v) || v.length > max || !v.every(isUuid)) return null
    return [...new Set(v)]
  }
  const engagementTypeTagIds = ids(b.engagementTypeTagIds, PROFILE_LIMITS.engagementTypes)
  if (!engagementTypeTagIds) return bad('engagement_type')
  const skillTagIds = ids(b.skillTagIds, PROFILE_LIMITS.skills)
  if (!skillTagIds) return bad('skills')
  const availability = b.availability == null || b.availability === '' ? 'available_now' : b.availability
  if (!AVAILABILITY.includes(availability)) return bad('availability')
  let availableFrom = null
  if (availability === 'available_from') {
    if (typeof b.availableFrom !== 'string' || !DATE.test(b.availableFrom)) return bad('available_from')
    availableFrom = b.availableFrom
  }
  let hoursPerWeek = null
  if (b.hoursPerWeek != null && b.hoursPerWeek !== '') {
    if (!intIn(b.hoursPerWeek, ...PROFILE_LIMITS.hoursPerWeek)) return bad('hours_per_week')
    hoursPerWeek = b.hoursPerWeek
  }
  let expectedPayPaise = null
  let expectedPayUnit = null
  const hasPay = b.expectedPayPaise != null && b.expectedPayPaise !== ''
  const hasUnit = b.expectedPayUnit != null && b.expectedPayUnit !== ''
  if (hasPay || hasUnit) {
    if (!hasPay || !hasUnit || !intIn(b.expectedPayPaise, 1, PROFILE_LIMITS.payRupees * 100) || !PAY_UNITS.includes(b.expectedPayUnit)) return bad('expected_pay')
    expectedPayPaise = b.expectedPayPaise
    expectedPayUnit = b.expectedPayUnit
  }
  return {
    ok: true,
    value: {
      name,
      birthDate,
      headline: headline || null,
      about: about || null,
      workMode,
      cityTagId,
      pinCode,
      engagementTypeTagIds,
      skillTagIds,
      availability,
      availableFrom,
      hoursPerWeek,
      expectedPayPaise,
      expectedPayUnit,
      consentProfile: b.consentProfile === true,
      consentShare: b.consentShare === true,
    },
  }
}

/** Words for each missing code, for the profile page and the opportunity page (AC-11, AC-13). */
export const MISSING_LABELS = {
  name: 'Your full name',
  birth_date: 'Your date of birth',
  work_mode: 'How you want to work',
  pin_code: 'Add your PIN code',
  city: 'Your city',
  engagement_type: 'At least one kind of work you want',
  consent: 'Your consent to use your profile',
}
