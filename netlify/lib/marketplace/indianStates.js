// Canonical list of India's 28 states and 8 union territories (spec 0011).
// Used by the location seed generator, the State picker, PIN lookup, and state-scoped city lists.

export const INDIAN_STATES = Object.freeze([
  // States (28)
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  // Union territories (8)
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
])

const key = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// Alternate spellings seen in India Post, LGD, and legacy datasets → official name in INDIAN_STATES.
const SPELLING_MAP = new Map([
  ...INDIAN_STATES.map((s) => [key(s), s]),
  ['the dadra and nagar haveli and daman and diu', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['dadra and nagar haveli', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['daman and diu', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['nct of delhi', 'Delhi'],
  ['new delhi', 'Delhi'],
  ['orissa', 'Odisha'],
  ['pondicherry', 'Puducherry'],
  ['uttaranchal', 'Uttarakhand'],
  ['chattisgarh', 'Chhattisgarh'],
  ['tamilnadu', 'Tamil Nadu'],
  ['jammu kashmir', 'Jammu and Kashmir'],
  ['j and k', 'Jammu and Kashmir'],
  ['andaman nicobar islands', 'Andaman and Nicobar Islands'],
  ['a and n islands', 'Andaman and Nicobar Islands'],
  ['westbengal', 'West Bengal'],
])

/** Return the canonical state/UT name, or null if unknown or blank. */
export function canonicalState(raw) {
  const k = key(raw)
  if (!k || k === 'na' || k === 'none' || k === 'null') return null
  return SPELLING_MAP.get(k) ?? null
}

export function isIndianState(raw) {
  return canonicalState(raw) !== null && INDIAN_STATES.includes(raw)
}
