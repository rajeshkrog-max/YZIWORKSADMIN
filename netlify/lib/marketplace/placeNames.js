// Shared place-name normalization, cleaning, and PIN → suggested City rule (spec 0011).
// Pure and browser safe: used by the seed generator, PIN lookup, and HR/form validation.

/** Canonical matching form for place names: lower case, '&' → 'and', punctuation removed, spaces collapsed. */
export function placeKey(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.'’`()[\],/-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Municipal suffixes removed from LGD localbody names so "Vijayawada Municipal Corporation" → "Vijayawada".
const ULB_PREFIX_RE = /^(city corporation|municipal corporation|nagar palika|nagar parishad|nagar panchayat|town panchayat|town committee|town council)\s+/i
const ULB_SUFFIX_RE = /\s+(municipal corporation|m\s*\.?\s*corp\.?|city corporation|nct municipal council|municipal council|municipal committee|municipal board|town municipal council|city municipal council|notified area council|notified area committee|notified area|town panchayat|town committee|town council|nagar panchayat|nagar parishad|nagar palika|municipality\s*\(nagar palika\)|municipality|corporation)$/i

/** Clean an official localbody name for display while keeping meaningful multi-word names intact. */
export function cleanLocalbodyName(raw) {
  let s = String(raw ?? '').trim().replace(/\s+/g, ' ')
  // Remove trailing "(Nagar Palika)" or "(M Corp.)" style parenthetical type labels.
  s = s.replace(/\s*\((?:m\s*\.?\s*corp\.?|np|mc|tmc|cmc|tp|mb|nac|nagar palika|municipality)\)\s*$/i, '')
  s = s.replace(ULB_SUFFIX_RE, '').trim()
  s = s.replace(ULB_PREFIX_RE, '').trim()
  // Title-case ALL-CAPS names gently (preserve short hyphenated segments).
  if (s && s === s.toUpperCase() && /[A-Z]{3,}/.test(s)) {
    s = s
      .toLowerCase()
      .replace(/(^|[\s-])([a-z])/g, (_, sep, ch) => `${sep}${ch.toUpperCase()}`)
  }
  return s || String(raw ?? '').trim()
}

// Post office type suffixes stripped before matching office names against city tags.
const OFFICE_SUFFIX_RE = /\s+(?:g\.?\s*p\.?\s*o\.?|h\.?\s*o\.?|s\.?\s*o\.?|b\.?\s*o\.?|e\.?\s*d\.?\s*s\.?\s*o\.?|e\.?\s*d\.?\s*b\.?\s*o\.?|ndso|ndbo|t\.?\s*s\.?\s*o\.?)$/i

/** Strip post office suffix (H.O, S.O, B.O, G.P.O) and return the placeKey. */
export function officePlaceKey(raw) {
  const s = String(raw ?? '').trim().replace(OFFICE_SUFFIX_RE, '').trim()
  return placeKey(s)
}

/**
 * Spec 0011 town rule for a PIN code:
 * Given the postal_codes rows for one State and the active city tags in that State:
 *   1. Match stripped office names against town names or search aliases; if exactly one town matches, return it.
 *   2. Otherwise match district names against town names or search aliases; if exactly one town matches, return it.
 *   3. Otherwise return null.
 */
export function suggestCityForPin({ pinRows, stateCities }) {
  if (!pinRows?.length || !stateCities?.length) return null
  const byKey = new Map()
  const add = (k, city) => {
    if (!k) return
    if (!byKey.has(k)) byKey.set(k, new Map())
    byKey.get(k).set(city.id, city)
  }
  for (const c of stateCities) {
    add(placeKey(c.label), c)
    for (const alias of c.searchAliases ?? c.aliases ?? []) add(placeKey(alias), c)
  }

  const officeMatches = new Map()
  for (const row of pinRows) {
    for (const office of row.officeNames ?? row.office_names ?? []) {
      const hits = byKey.get(officePlaceKey(office))
      if (hits) for (const [id, c] of hits) officeMatches.set(id, c)
    }
  }
  if (officeMatches.size === 1) return [...officeMatches.values()][0]

  const distMatches = new Map()
  for (const row of pinRows) {
    const dk = placeKey(row.district)
    const hits = byKey.get(dk)
    if (hits) for (const [id, c] of hits) distMatches.set(id, c)
  }
  if (distMatches.size === 1) return [...distMatches.values()][0]

  return null
}

/** Format a raw district name from ALL CAPS India Post records into readable Title Case. */
export function titleDistrict(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ')
  if (!s || s.toUpperCase() === 'NA') return ''
  if (s === s.toUpperCase()) {
    return s
      .toLowerCase()
      .replace(/(^|[\s-/(])([a-z])/g, (_, sep, ch) => `${sep}${ch.toUpperCase()}`)
  }
  return s
}

/** Well-formed 6-digit Indian PIN code (first digit 1-9). */
export const PIN_RE = /^[1-9][0-9]{5}$/
export const isValidPin = (raw) => PIN_RE.test(String(raw ?? '').trim())
