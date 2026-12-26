// Where a job is, from the words a board gives (spec 0016): a country name and whether it is remote. Pure.
import { INDIAN_CITIES } from '../indianCities.js'

const COUNTRIES = [
  ['India', /\bindia\b/i], ['United States', /\b(usa|u\.s\.a?\.?|united states|us only)\b/i], ['United Kingdom', /\b(uk|u\.k\.|united kingdom|england|scotland|wales)\b/i],
  ['Germany', /\b(germany|deutschland)\b/i], ['Canada', /\bcanada\b/i], ['Australia', /\baustralia\b/i], ['Singapore', /\bsingapore\b/i],
  ['United Arab Emirates', /\b(uae|u\.a\.e\.|united arab emirates|dubai|abu dhabi)\b/i], ['Japan', /\bjapan\b/i], ['France', /\bfrance\b/i],
  ['Netherlands', /\bnetherlands\b/i], ['Switzerland', /\bswitzerland\b/i], ['Austria', /\baustria\b/i], ['Spain', /\bspain\b/i], ['Ireland', /\bireland\b/i],
  ['Saudi Arabia', /\bsaudi\b/i], ['Qatar', /\bqatar\b/i], ['Philippines', /\bphilippines\b/i], ['Malaysia', /\bmalaysia\b/i], ['Pakistan', /\bpakistan\b/i],
  ['Bangladesh', /\bbangladesh\b/i], ['Nigeria', /\bnigeria\b/i], ['South Africa', /\bsouth africa\b/i],
]
const INDIAN_CITY_NAMES = INDIAN_CITIES.map(([city]) => city.toLowerCase())
const INDIAN_CITY_RE = new RegExp(`\\b(${[...new Set(INDIAN_CITY_NAMES)].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}|bangalore|bengaluru|mumbai|new delhi|delhi ncr|noida|gurgaon|pune|hyderabad|chennai|kolkata)\\b`, 'i')

/** The country named in `text`, or `fallback` (a country or null). Indian cities count as India. */
export function countryOf(text, fallback = null) {
  const s = String(text ?? '')
  if (!s.trim()) return fallback
  // A job open to several countries ("USA, Canada, Europe") has no single country.
  const found = COUNTRIES.filter(([, re]) => re.test(s)).map(([name]) => name)
  if (INDIAN_CITY_RE.test(s) && !found.includes('India')) found.push('India')
  return found.length === 1 ? found[0] : found.length ? null : fallback
}

export const isRemoteText = (text) => /\b(remote|work from home|wfh|anywhere|worldwide|distributed)\b/i.test(String(text ?? ''))
