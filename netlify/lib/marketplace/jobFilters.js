// Find Work filters (spec 0008, AC-3 to AC-6). Pure and browser safe: the server parses a request
// with it, and the page builds the same address from it, so a shared link restores the same view.
// Slugs are only shape checked here; the repository answers 400 for a slug that is not an active tag.
import { PAY_UNITS, WORK_MODES } from './profileRules.js'

export const FILTER_LIMITS = { tokens: 5, minToken: 2, qChars: 80, skills: 5, payRupees: 10_000_000 }
const SLUG = /^[a-z0-9][a-z0-9_-]{0,59}$/

/** The keyword tokens (AC-4): trimmed, split on spaces, 2+ characters, not only `*`, at most 5. */
export function keywordTokens(q) {
  return String(q ?? '')
    .slice(0, FILTER_LIMITS.qChars)
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= FILTER_LIMITS.minToken && !/^\*+$/.test(t))
    .slice(0, FILTER_LIMITS.tokens)
}

/** `%`, `_` and `\` escaped for an ILIKE pattern (used with ESCAPE '\'). */
export const likeEscape = (token) => token.replace(/[\\%_]/g, (c) => `\\${c}`)

/**
 * Reads filters from URLSearchParams (or anything with get/getAll).
 * → { ok: true, filters } or { ok: false, field }. Empty values count as absent.
 */
export function parseJobFilters(params) {
  const get = (k) => {
    const v = params.get(k)
    return v == null || v === '' ? null : v
  }
  const bad = (field) => ({ ok: false, field })
  const filters = { tokens: keywordTokens(get('q')), q: (get('q') ?? '').slice(0, FILTER_LIMITS.qChars).trim() }

  for (const key of ['type', 'city']) {
    const v = get(key)
    if (v != null && !SLUG.test(v)) return bad(key)
    filters[key] = v
  }
  const mode = get('mode')
  if (mode != null && !WORK_MODES.includes(mode)) return bad('mode')
  filters.mode = mode

  const skills = [...new Set((params.getAll('skill') ?? []).filter((s) => s !== ''))]
  if (skills.length > FILTER_LIMITS.skills || !skills.every((s) => SLUG.test(s))) return bad('skill')
  filters.skills = skills

  const pay = get('pay')
  const unit = get('unit')
  if ((pay == null) !== (unit == null)) return bad(pay == null ? 'pay' : 'unit')
  if (pay != null) {
    if (!/^\d{1,8}$/.test(pay) || Number(pay) < 1 || Number(pay) > FILTER_LIMITS.payRupees) return bad('pay')
    if (!PAY_UNITS.includes(unit)) return bad('unit')
    filters.payMinPaise = Number(pay) * 100
    filters.payUnit = unit
  } else {
    filters.payMinPaise = null
    filters.payUnit = null
  }

  const forMe = get('for')
  if (forMe != null && forMe !== 'me') return bad('for')
  filters.forMe = forMe === 'me'
  return { ok: true, filters }
}

/** True when any filter narrows the list (for the Clear filters button). */
export const hasFilters = (f) => Boolean(f.q || f.type || f.city || f.mode || f.skills?.length || f.payUnit)

/** The address query for a set of filters, in a stable order (the inverse of parseJobFilters). */
export function filtersToQuery({ q, type, city, mode, skills = [], pay, unit, forMe } = {}) {
  const p = new URLSearchParams()
  if (q) p.set('q', q)
  if (type) p.set('type', type)
  if (city) p.set('city', city)
  if (mode) p.set('mode', mode)
  for (const s of skills) p.append('skill', s)
  if (pay && unit) {
    p.set('pay', String(pay))
    p.set('unit', unit)
  }
  if (forMe) p.set('for', 'me')
  return p.toString()
}
