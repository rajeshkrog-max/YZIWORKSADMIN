// Small helpers every marketplace repository uses (spec 0006, "Interface surface").
import { invalid } from './errors.js'

/**
 * Run fn inside a transaction. Repositories take "a Prisma client or a transaction": a transaction
 * client has no $transaction of its own, so a call made inside one joins it instead of nesting.
 */
export function inTransaction(db, fn) {
  return typeof db.$transaction === 'function' ? db.$transaction(fn) : fn(db)
}

export const MAX_PAGE = 50

/** Prisma paging args: newest first by id (UUID v7 sorts by creation time), `cursor` is the last id seen. */
export function pageArgs({ cursor, limit } = {}) {
  const take = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), MAX_PAGE)
  return {
    take,
    orderBy: { id: 'desc' },
    ...(cursor ? { cursor: { id: String(cursor) }, skip: 1 } : {}),
  }
}

/** { items, nextCursor } from a page of raw rows and their projections (null projections dropped). */
export function pageResult(rows, projected, take) {
  return {
    items: projected.filter(Boolean),
    nextCursor: rows.length === take ? rows[rows.length - 1].id : null,
  }
}

/** A row without its relations: only scalar values (and Dates) stay. Used before logging a diff. */
export function scalarsOf(row) {
  const o = {}
  for (const [k, v] of Object.entries(row ?? {})) {
    if (v === null || v instanceof Date || typeof v !== 'object') o[k] = v
  }
  return o
}

/** A version number the client sent back (AC-10). */
export function requireVersion(version) {
  const v = typeof version === 'string' ? Number(version) : version
  if (!Number.isInteger(v) || v < 1) throw invalid('version')
  return v
}

/** Keep only the listed keys that are present in data (an allow list for writes). */
export function allowed(data, keys) {
  const o = {}
  for (const k of keys) if (data && Object.hasOwn(data, k) && data[k] !== undefined) o[k] = data[k]
  return o
}

/** A YYYY-MM-DD string (or null) as the Date Prisma wants for a @db.Date column. */
export function dateColumn(value, field) {
  if (value === null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid(field)
  const d = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw invalid(field)
  return d
}

/** Trimmed text, or null for empty. */
export function textOrNull(value) {
  if (value == null) return null
  const s = String(value).trim()
  return s === '' ? null : s
}
