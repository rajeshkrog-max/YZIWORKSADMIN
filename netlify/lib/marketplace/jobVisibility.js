// What the public may see of a job, and whether it is expired (spec 0007, AC-14, AC-15, call 3). Pure.
// The same rule lives in SQL in the view public_jobs; both must stay equal (tested on the database).
import { indiaToday, toDateOnly } from './age.js'

/** Statuses that can be public at all. draft, submitted and rejected never are, whatever the flags. */
export const PUBLIC_STATUSES = Object.freeze(['open', 'paused', 'filled', 'closed'])
/** Statuses that make a visible job expired. */
const INACTIVE_STATUSES = new Set(['paused', 'filled', 'closed'])

export const EXPIRED_LABEL = 'Oops, you just missed this opportunity.'

/** Visible and in a public status (AC-14). */
export function isPublicJob(row) {
  return Boolean(row?.visible) && PUBLIC_STATUSES.includes(row.status)
}

/** A public job that can no longer be applied to: Active off, paused, filled, closed, or past apply_by (AC-15). */
export function isExpired(row, today = indiaToday()) {
  if (!row) return false
  if (!row.active || INACTIVE_STATUSES.has(row.status)) return true
  const applyBy = toDateOnly(row.applyBy)
  return Boolean(applyBy && applyBy < today)
}

/** Public and not expired (AC-19). */
export function canApplyTo(row, today = indiaToday()) {
  return isPublicJob(row) && !isExpired(row, today)
}

/** Visible may be switched on only in a public status (AC-10, `not_publishable`). */
export function isPublishable(status) {
  return PUBLIC_STATUSES.includes(status)
}
