// Date helpers for the field rules (spec 0020, AC-11). Pure and browser safe.
// "Today" is always the date in India, from indiaToday() in marketplace/age.js.
import { ageOn, indiaToday } from '../marketplace/age.js'

export { ageOn, indiaToday }

// The day the rules count from. Normally today in India; a route that already has its own `today`
// (tests pin one) passes it to parseForm, which sets it here for the length of one synchronous check.
let pinnedToday = null
/** Today for the field rules. */
export const fieldToday = () => pinnedToday ?? indiaToday()
/** Run `fn` with the rules' today set to `today` (no-op when today is empty). */
export function atToday(today, fn) {
  if (!today) return fn()
  const prev = pinnedToday
  pinnedToday = today
  try {
    return fn()
  } finally {
    pinnedToday = prev
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function parts(s) {
  const m = ISO_DATE.exec(String(s ?? ''))
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const check = new Date(Date.UTC(y, mo - 1, d))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null
  return { y, mo, d }
}

const pad = (n) => String(n).padStart(2, '0')
const fmt = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`

/** Is `s` a real calendar date written as YYYY-MM-DD? */
export const isRealDate = (s) => parts(s) != null

/** `iso` moved by `n` days. */
export function addDays(iso, n) {
  const p = parts(iso)
  return fmt(new Date(Date.UTC(p.y, p.mo - 1, p.d + n)))
}

/** `iso` moved by `n` years; 29 February becomes 28 February in a year that is not a leap year. */
export function addYears(iso, n) {
  const p = parts(iso)
  const y = p.y + n
  const last = new Date(Date.UTC(y, p.mo, 0)).getUTCDate()
  return fmt(new Date(Date.UTC(y, p.mo - 1, Math.min(p.d, last))))
}

/**
 * A date and time typed in a datetime-local box (India time) or a full ISO string → a Date, or null.
 * 'YYYY-MM-DDTHH:mm' without a zone is read as India time (+05:30).
 */
export function parseIndiaDateTime(value) {
  const s = String(value ?? '').trim()
  const local = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (local) {
    if (!isRealDate(local[1]) || Number(local[2]) > 23 || Number(local[3]) > 59) return null
    const d = new Date(`${local[1]}T${local[2]}:${local[3]}:${local[4] ?? '00'}+05:30`)
    return Number.isNaN(d.getTime()) ? null : d
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}
