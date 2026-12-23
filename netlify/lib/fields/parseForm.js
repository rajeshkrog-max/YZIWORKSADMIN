// parseForm: one call that checks a request body against a form (spec 0020, AC-1, AC-12). Pure, browser safe.
//
//   parseForm(form, body, { before, codes, all, today }) → { ok: true, value } | { ok: false, field, message, key }
//
// - form: a z.object of field kinds, optionally given cross field rules with withRules().
// - Only the keys present in body are checked (a PATCH or a partial save is never refused for a missing key;
//   what is required stays the route's own business). `all: true` checks every key (browser submit).
// - before: the stored row's values by body key. A sent value whose cleaned form equals the cleaned stored value
//   passes without the new rule, so nobody is locked out of saving a record that predates the rules (AC-12).
// - codes: body key → the field code the page already expects ('birthDate' → 'birth_date').
// - value holds the cleaned value of every checked key; merge it over the body before the existing readers run.
import * as z from 'zod'
import { normOf } from './kinds.js'
import { atToday } from './dates.js'

const RULES = new WeakMap()
const CODES = new WeakMap()

/**
 * Attach cross field rules and field codes to a form. A rule is
 *   { fields: ['payMinPaise', 'payMaxPaise'], check(values) → { key, message } | null }
 * where values are the cleaned sent values merged over before. It runs only when one of its fields was sent and changed.
 */
export function withRules(form, { rules = [], codes = {} } = {}) {
  RULES.set(form, rules)
  CODES.set(form, codes)
  return form
}

export const rulesOf = (form) => RULES.get(form) ?? []
export const codesOf = (form) => CODES.get(form) ?? {}

const has = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k)

function same(kind, a, b) {
  const norm = normOf(kind)
  let x, y
  try {
    x = norm(a)
    y = norm(b)
  } catch {
    return false
  }
  const blank = (v) => v === null || v === undefined || v === ''
  if (blank(x) && blank(y)) return true
  if (x instanceof Date || y instanceof Date) return String(x) === String(y)
  return JSON.stringify(x) === JSON.stringify(y)
}

/** Is the sent value for `key` the same as the stored one? */
export function unchanged(form, key, body, before) {
  if (!before || !has(before, key)) return false
  return same(form.shape[key], body?.[key], before[key])
}

const fail = (form, key, message, codes) => {
  const map = { ...codesOf(form), ...codes }
  return { ok: false, key, field: map[key] ?? key, message }
}

// A value for a cross field rule: the cleaned value when checked, a sent key outside the form as sent
// (for example a pay unit), else the stored value.
function pick(form, k, value, sent, before) {
  if (has(value, k)) return value[k]
  if (!form.shape[k] && has(sent, k)) return sent[k] === '' ? null : sent[k]
  if (before && has(before, k)) return before[k]
  return null
}

export function parseForm(form, body, { before = null, codes = {}, all = false, today = null } = {}) {
  return atToday(today, () => parseNow(form, body, { before, codes, all }))
}

function parseNow(form, body, { before, codes, all }) {
  const b = body && typeof body === 'object' ? body : {}
  const value = {}
  const changed = new Set()
  for (const key of Object.keys(form.shape)) {
    if (!all && !has(b, key)) continue
    if (unchanged(form, key, b, before)) {
      value[key] = normOf(form.shape[key])(b[key])
      continue
    }
    changed.add(key)
    const r = form.shape[key].safeParse(b[key])
    if (!r.success) return fail(form, key, r.error.issues[0]?.message ?? 'Please check this field', codes)
    value[key] = r.data
  }
  for (const rule of rulesOf(form)) {
    if (!rule.fields.some((k) => changed.has(k))) continue
    const merged = {}
    for (const k of rule.fields) merged[k] = pick(form, k, value, b, before)
    const hit = rule.check(merged)
    if (hit) return fail(form, hit.key, hit.message, codes)
  }
  return { ok: true, value }
}

/** Every failing field at once, for the browser: { key: message }. Same rules as parseForm with all: true. */
export function formErrors(form, values, { before = null, keys = null } = {}) {
  const errors = {}
  const changed = new Set()
  const value = {}
  for (const key of keys ?? Object.keys(form.shape)) {
    if (!form.shape[key]) continue
    if (unchanged(form, key, values, before)) continue
    changed.add(key)
    const r = form.shape[key].safeParse(values?.[key])
    if (r.success) value[key] = r.data
    else errors[key] = r.error.issues[0]?.message ?? 'Please check this field'
  }
  for (const rule of rulesOf(form)) {
    if (!rule.fields.some((k) => changed.has(k))) continue
    if (rule.fields.some((k) => errors[k])) continue
    const merged = {}
    for (const k of rule.fields) merged[k] = pick(form, k, value, values, before)
    const hit = rule.check(merged)
    if (hit) errors[hit.key] = hit.message
  }
  return errors
}

export { z }
