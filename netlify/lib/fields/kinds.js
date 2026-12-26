// One Zod schema per field kind (spec 0020, Standard definition). Pure, no I/O: the browser and the server
// both import this file. Every text kind cleans first (cleanLine or cleanBlock, then NFC) and checks after,
// so ' A@B.com' is checked as 'a@b.com'. Messages are plain words and never repeat the value.
import * as z from 'zod'
import { cleanBlock, cleanLine } from '../marketplace/names.js'
import { findContact } from './contact.js'
import { addDays, addYears, ageOn, fieldToday, isRealDate, parseIndiaDateTime } from './dates.js'
import { cleanMobile } from './mobile.js'

const line = (v) => cleanLine(v).normalize('NFC')
const block = (v) => cleanBlock(v).normalize('NFC')
const pinNorm = (v) => String(v ?? '').replace(/\s/g, '')

// How a kind cleans a value, kept beside the schema so parseForm can tell "unchanged" (AC-12)
// by comparing the cleaned sent value with the cleaned stored value.
const NORMS = new WeakMap()
const withNorm = (schema, norm) => {
  NORMS.set(schema, norm)
  return schema
}
/** The cleaning a kind applies, or a plain cleanLine for anything else. */
export function normOf(schema) {
  return NORMS.get(schema) ?? ((v) => (typeof v === 'string' ? line(v) : v))
}

const text = (msg = 'Please enter text') => z.string({ error: msg })
const letterCount = (s) => (s.match(/\p{L}/gu) ?? []).length
const contactIssue = (s, ctx) => {
  const hit = findContact(s)
  if (hit) ctx.addIssue({ code: 'custom', message: `Please remove the ${hit}` })
}

// ---------- people ----------

export const personName = withNorm(
  text('Please enter your name')
    .transform(line)
    .pipe(
      z
        .string()
        .min(2, 'Please enter your name')
        .max(120, 'Please keep your name under 120 characters')
        .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u, 'Please use letters only in your name')
        .refine((s) => letterCount(s) >= 2, 'Please enter your name'),
    ),
  line,
)

const emailNorm = (v) => line(v).toLowerCase()
export const email = withNorm(
  text('Please enter your email')
    .transform(emailNorm)
    .pipe(z.string().max(254, 'Please use a shorter email').pipe(z.email('Please enter a valid email'))),
  emailNorm,
)

export { cleanMobile }
export const indianMobile = withNorm(
  z
    .union([z.string(), z.number()], { error: 'Please enter a valid 10 digit mobile number' })
    .transform((v) => cleanMobile(v))
    .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Please enter a valid 10 digit mobile number')),
  cleanMobile,
)

/** Browser only (MSG91 checks the code itself; the server sees a token). */
export const otp = (n) =>
  text('Please enter the code')
    .transform((v) => v.replace(/\s/g, ''))
    .pipe(z.string().regex(new RegExp(`^\\d{${n}}$`), `Please enter the ${n} digit code`))

const codeNorm = (v) => line(v).toUpperCase()
export const accessCode = withNorm(
  text('Please enter your code')
    .transform(codeNorm)
    .pipe(z.string().regex(/^[A-Z0-9_-]{3,40}$/, 'Please check your code. It has letters and numbers only')),
  codeNorm,
)

// ---------- names of things ----------

export const skillName = withNorm(
  text('Please enter a skill')
    .transform(line)
    .pipe(
      z
        .string()
        .min(2, 'Please enter a skill of at least 2 characters')
        .max(60, 'Please keep the skill under 60 characters')
        .regex(/^[\p{L}\p{M}\p{N} +#.&/()-]+$/u, 'Please use letters, numbers and + # . & / - ( ) only in a skill')
        .refine((s) => letterCount(s) >= 1, 'A skill needs at least one letter')
        .superRefine((s, ctx) => {
          const hit = findContact(s)
          if (hit) ctx.addIssue({ code: 'custom', message: `A skill cannot be a ${hit}` })
        }),
    ),
  line,
)

export const cityName = withNorm(
  text('Please enter a city')
    .transform(line)
    .pipe(
      z
        .string()
        .min(2, 'Please enter a city')
        .max(80, 'Please keep the city under 80 characters')
        .regex(/^[\p{L}\p{M} .'()-]+$/u, 'Please use letters only in the city')
        .refine((s) => letterCount(s) >= 1, 'Please use letters only in the city'),
    ),
  line,
)

export const pinCode = withNorm(
  text('Please enter a valid 6 digit PIN code')
    .transform(pinNorm)
    .pipe(z.string().regex(/^[1-9][0-9]{5}$/, 'Please enter a valid 6 digit PIN code')),
  pinNorm,
)

/** Company, business, job title, role, "Other" answers, subject (AC-6). */
export const orgText = (max = 120) =>
  withNorm(
    text()
      .transform(line)
      .pipe(
        z
          .string()
          .min(2, 'Please enter at least 2 characters')
          .max(max, `Please keep this under ${max} characters`)
          .regex(/^[\p{L}\p{M}\p{N}\p{Pd} '"‘’“”&.,()/+#@:|%!_₹]+$/u, 'Please remove the special characters')
          .refine((s) => letterCount(s) >= 1, 'Please use at least one letter')
          .superRefine(contactIssue),
      ),
    line,
  )

const linkNorm = (v) => {
  const s = line(v)
  if (!s) return s
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`
}
/** Websites: 'acme.in' or 'https://acme.in' → 'https://acme.in' (AC-8). */
export const link = (max = 200) =>
  withNorm(
    text('Please enter a link')
      .transform(linkNorm)
      .pipe(
        z
          .string()
          .max(max, `Please keep the link under ${max} characters`)
          .refine((s) => {
            if (/\s/.test(s)) return false
            try {
              const u = new URL(s)
              return (u.protocol === 'https:' || u.protocol === 'http:') && /^[^.]+(\.[^.]+)+$/.test(u.hostname)
            } catch {
              return false
            }
          }, 'Please enter a website like acme.in'),
      ),
    linkNorm,
  )

// ---------- text ----------

/** Free text: cleaned, the field's limit, no phone number, email or link (AC-9). */
export const freeText = (max) =>
  withNorm(
    text()
      .transform(block)
      .pipe(z.string().max(max, `Please keep this under ${max} characters`).superRefine(contactIssue)),
    block,
  )

/** Search boxes: cleaned and cut to the box's limit, nothing else. */
export const searchText = (max = 100) =>
  withNorm(text().transform(line).pipe(z.string().max(max, `Please keep the search under ${max} characters`)), line)

// ---------- numbers ----------

// A number, or a string of digits (with an optional decimal part so we can say "whole numbers" rather than change it).
const toNumber = (v) => {
  if (typeof v !== 'string') return v
  const s = v.trim().replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : v
}
const numNorm = (v) => toNumber(v)

/** A whole number from lo to hi (AC-10). Never turns '' into 0 and never rounds. */
export const count = (lo, hi, { decimal = 'Please use a whole number', range } = {}) =>
  withNorm(
    z.preprocess(
      toNumber,
      z
        .number({ error: 'Please enter a number' })
        .refine(Number.isInteger, decimal)
        .refine((n) => n >= lo && n <= hi, range ?? `Please enter a number from ${lo} to ${hi}`),
    ),
    numNorm,
  )

export const PAISE_MIN = 100
export const PAISE_MAX = 1_000_000_000
/** Pay on the wire and in the database: whole paise, ₹1 to ₹1 crore. */
export const paise = count(PAISE_MIN, PAISE_MAX, { decimal: 'Please use whole rupees', range: 'Please enter pay from ₹1 to ₹1,00,00,000' })
/** Pay as typed on screen: whole rupees, ₹1 to ₹1 crore. The page multiplies by 100 before sending. */
export const rupees = count(1, PAISE_MAX / 100, { decimal: 'Please use whole rupees', range: 'Please enter pay from ₹1 to ₹1,00,00,000' })

// ---------- dates ----------

/**
 * A real YYYY-MM-DD date. `check(date, today)` returns a message when the date is out of range.
 * today is the date in India (indiaToday), read at check time.
 */
export const isoDate = (check, { invalid = 'Please enter a real date' } = {}) =>
  withNorm(
    text(invalid)
      .transform((v) => v.trim())
      .pipe(
        z
          .string()
          .refine(isRealDate, invalid)
          .superRefine((s, ctx) => {
            if (!check || !isRealDate(s)) return
            const msg = check(s, fieldToday())
            if (msg) ctx.addIssue({ code: 'custom', message: msg })
          }),
      ),
    (v) => String(v ?? '').trim(),
  )

/** Ranges for isoDate, each a function of (date, today) → message or null. */
export const DATE_RANGES = {
  birthDate: (d, today) => {
    const age = ageOn(d, today)
    return age == null || age < 14 || age > 100 ? 'Please check your date of birth (age 14 to 100)' : null
  },
  todayToYears: (years, what = 'date') => (d, today) => {
    if (d < today) return `The ${what} cannot be in the past`
    if (d > addYears(today, years)) return `The ${what} must be within ${years} year${years === 1 ? '' : 's'}`
    return null
  },
  engagement: (d, today) =>
    d < addYears(today, -2) || d > addYears(today, 5) ? 'Please pick a date from 2 years ago to 5 years ahead' : null,
  filter: (d, today) => (d < '2020-01-01' || d > addYears(today, 1) ? 'Please pick a date from 2020 to next year' : null),
}

/** A date and time from a datetime-local box (India time), from now to `years` ahead → ISO string. */
export const isoDateTime = (years = 1) =>
  text('Please enter a date and time')
    .transform((v, ctx) => {
      const d = parseIndiaDateTime(v)
      if (!d) {
        ctx.addIssue({ code: 'custom', message: 'Please enter a real date and time' })
        return z.NEVER
      }
      return d
    })
    .refine((d) => d.getTime() >= Date.now() - 5 * 60_000, 'Please pick a time from now on')
    .refine((d) => d.getTime() <= new Date(addDays(addYears(fieldToday(), years), 1)).getTime(), `Please pick a time within ${years} year${years === 1 ? '' : 's'}`)
    .transform((d) => d.toISOString())

// ---------- choices and ids ----------

export const oneOf = (list) => z.enum(list, { error: 'Please choose one of the options' })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const tagId = z.string({ error: 'Please pick from the list' }).regex(UUID, 'Please pick from the list')
export const tagIds = (max) =>
  z
    .array(tagId, { error: 'Please pick from the list' })
    .max(max, `Please pick at most ${max}`)
    .transform((ids) => [...new Set(ids)])

// ---------- optional ----------

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && cleanLine(v) === '')
/** '' (or spaces), null or missing → null; anything else must pass the kind. */
export function optional(kind) {
  return withNorm(z.preprocess((v) => (isBlank(v) ? null : v), kind.nullable()), (v) => (isBlank(v) ? null : normOf(kind)(v)))
}
