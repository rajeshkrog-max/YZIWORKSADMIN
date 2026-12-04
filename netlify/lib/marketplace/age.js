// The age rule for candidate profiles (spec 0006, AC-4, call 8). Pure: the caller passes today's date.
//
// Ages are counted in India time (Asia/Kolkata) by comparing (year, month, day), so someone born on
// 29 February turns 18 on 1 March in a year that is not a leap year.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Today's date in India as YYYY-MM-DD. `now` is injectable for tests. */
export function indiaToday(now = new Date()) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** A YYYY-MM-DD string from a string or a Date (a Prisma @db.Date column is a Date at UTC midnight). */
export function toDateOnly(value) {
  if (value == null || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)
  const s = String(value)
  return parseDate(s) ? s : null
}

function parseDate(s) {
  const m = DATE.exec(s)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const check = new Date(Date.UTC(y, mo - 1, d))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null
  return { y, mo, d }
}

/** Whole years between birthDate and today (both YYYY-MM-DD), or null when either is invalid. */
export function ageOn(birthDate, today) {
  const b = parseDate(toDateOnly(birthDate) ?? '')
  const t = parseDate(toDateOnly(today) ?? '')
  if (!b || !t) return null
  const beforeBirthday = t.mo < b.mo || (t.mo === b.mo && t.d < b.d)
  return t.y - b.y - (beforeBirthday ? 1 : 0)
}

/**
 * AC-4: a profile is saved only when
 *   (a) the person is 18 or more today, or
 *   (b) they are under 18 and have an active guardian consent whose OTP was verified, or
 *   (c) no birth date is known, they are a legacy Sera user, and their email is verified.
 */
export function meetsAgeRule({ birthDate, legacySeraUser, emailVerified, guardianVerified, today } = {}) {
  const day = toDateOnly(today) ?? indiaToday()
  if (birthDate == null || birthDate === '') {
    return legacySeraUser && emailVerified ? { ok: true } : { ok: false, error: 'age_rule' }
  }
  const age = ageOn(birthDate, day)
  if (age == null || age < 0) return { ok: false, error: 'age_rule' }
  if (age >= 18) return { ok: true }
  return guardianVerified ? { ok: true } : { ok: false, error: 'age_rule' }
}
