// The filters and page size the job feed accepts, read from the address and checked (spec 0016). Pure.
import { CATEGORY_KEYS } from './categories.js'
import { JOB_TYPES, WEB_SOURCES, YZI_SOURCES } from './normalize.js'

export const POSTED_WINDOWS = { '24h': 24 * 3600 * 1000, '7d': 7 * 24 * 3600 * 1000, '30d': 30 * 24 * 3600 * 1000 }
export const FEED_PAGE_SIZES = [10, 20, 50]
export const DEFAULT_PAGE_SIZE = 20
const TAB_SOURCES = { yzi: YZI_SOURCES, web: WEB_SOURCES }

const many = (params, key) => params.getAll(key).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean)

/** → { ok: true, filters, limit, cursor } or { ok: false, field }. Unknown words are refused, never ignored. */
export function parseFeedFilters(params) {
  const filters = {}
  const q = (params.get('q') ?? '').replace(/\s+/g, ' ').trim()
  if (q) {
    if (q.length < 2 || q.length > 80) return { ok: false, field: 'q' }
    filters.words = q.toLowerCase().split(' ').slice(0, 5)
  }
  const tab = params.get('tab')
  if (tab) {
    if (!Object.hasOwn(TAB_SOURCES, tab)) return { ok: false, field: 'tab' }
    filters.source = [...TAB_SOURCES[tab]]
  }
  for (const [key, allowed] of [['source', WEB_SOURCES], ['category', CATEGORY_KEYS], ['type', JOB_TYPES]]) {
    const values = many(params, key)
    if (!values.length) continue
    if (values.length > 6 || values.some((v) => !allowed.includes(v))) return { ok: false, field: key }
    if (key === 'source' && tab) continue
    filters[key] = [...new Set(values)]
  }
  const workplace = params.get('workplace')
  if (workplace) {
    if (!['remote', 'onsite'].includes(workplace)) return { ok: false, field: 'workplace' }
    filters.workplace = workplace
  }
  const country = (params.get('country') ?? '').trim()
  if (country) {
    if (country.length > 60) return { ok: false, field: 'country' }
    filters.country = country
  }
  const posted = params.get('posted')
  if (posted) {
    if (!POSTED_WINDOWS[posted]) return { ok: false, field: 'posted' }
    filters.posted = posted
  }
  const rawLimit = params.get('limit')
  const limit = rawLimit == null || rawLimit === '' ? DEFAULT_PAGE_SIZE : Number(rawLimit)
  if (!FEED_PAGE_SIZES.includes(limit)) return { ok: false, field: 'limit' }
  const cursor = params.get('cursor')
  if (cursor && !/^[0-9a-fA-F-]{36}$/.test(cursor)) return { ok: false, field: 'cursor' }
  return { ok: true, filters, limit, cursor: cursor || null }
}
