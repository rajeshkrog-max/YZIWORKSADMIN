// The owner report (spec 0020, AC-14): stored values run through the same field kinds the forms use.
// Pure and browser safe: shape rules only (no DNS), changes nothing. Personal fields give no value, only the
// field and the rule broken; other values are cut to 60 characters. At most 500 items per kind.
import { PERSONAL_FIELDS } from '../marketplace/personalFields.js'
import { DATE_RANGES, cityName, count, email, freeText, indianMobile, isoDate, link, orgText, paise, personName, skillName } from './kinds.js'
import { atToday } from './dates.js'
import { profileForm } from './forms.js'

export const MAX_ITEMS_PER_KIND = 500
const VALUE_CHARS = 60

const day = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v)

/**
 * One entry per record kind: which entity's personal fields apply, the field kinds, and the screen that edits it.
 * A null fixPath reads "only the person can fix this" (users, profiles) or "no screen edits this yet" (cities).
 */
export const DATA_CHECKS = {
  user: {
    entity: 'user',
    fields: { name: personName, email, phone: indianMobile, birthDate: isoDate(DATE_RANGES.birthDate) },
    read: { birthDate: day },
    fixPath: () => null,
  },
  profile: {
    entity: 'candidate_profile',
    fields: { headline: profileForm.shape.headline, about: profileForm.shape.about, linkedinUrl: link(200), portfolioUrl: link(200) },
    fixPath: () => null,
  },
  skill: {
    entity: 'tag',
    fields: { label: skillName },
    fixPath: (row) => `/recruitment/lists?q=${encodeURIComponent(row.label ?? '')}`,
  },
  city: { entity: 'tag', fields: { label: cityName }, fixPath: () => null },
  job: {
    entity: 'opportunity',
    fields: {
      title: orgText(120),
      description: freeText(10000),
      responsibilities: freeText(5000),
      qualifications: freeText(5000),
      workHours: freeText(500),
      perks: freeText(500),
      payMinPaise: paise,
      payMaxPaise: paise,
      openings: count(1, 1000),
      experienceMinYears: count(0, 50),
      durationValue: count(1, 60),
    },
    // Job dates are not checked here: an old job's start date is rightly in the past.
    pairs: [{ fields: ['payMinPaise', 'payMaxPaise'], check: (r) => (r.payMinPaise != null && r.payMaxPaise != null && r.payMinPaise > r.payMaxPaise ? { field: 'payMaxPaise', rule: 'Pay to cannot be less than pay from' } : null) }],
    fixPath: (row) => (row.ref != null ? `/recruitment/jobs/${row.ref}` : null),
  },
  employer: {
    entity: 'employer',
    // The contact person's name and phone are personal even though the activity log list does not name them.
    personal: ['contactName', 'contactPhone'],
    fields: { name: orgText(120), contactName: personName, contactPhone: indianMobile, website: link(200) },
    fixPath: () => '/recruitment/employers',
  },
}
// A requirement is a job a business sent (status submitted): same fields, same editor.
DATA_CHECKS.requirement = DATA_CHECKS.job

const isPersonal = (check, field) => (PERSONAL_FIELDS[check.entity] ?? []).includes(field) || (check.personal ?? []).includes(field)

const blank = (v) => v == null || (typeof v === 'string' && v.trim() === '')

/** The items for one record: [{ kind, id, field, rule, fixPath, value? }]. */
export function checkRecord(kind, row) {
  const check = DATA_CHECKS[kind]
  if (!check || !row) return []
  const items = []
  const add = (field, rule) => {
    const item = { kind, id: row.id, field, rule, fixPath: check.fixPath(row) }
    if (!isPersonal(check, field)) item.value = String(row[field] ?? '').slice(0, VALUE_CHARS)
    items.push(item)
  }
  for (const [field, schema] of Object.entries(check.fields)) {
    const raw = check.read?.[field] ? check.read[field](row[field]) : row[field]
    if (blank(raw)) continue
    const r = schema.safeParse(raw)
    if (!r.success) add(field, r.error.issues[0]?.message ?? 'Please check this field')
  }
  for (const pair of check.pairs ?? []) {
    if (pair.fields.some((f) => items.some((i) => i.field === f))) continue
    const hit = pair.check(row)
    if (hit) add(hit.field, hit.rule)
  }
  return items
}

/**
 * Collects items across records of one kind, keeping at most 500 but counting all.
 * `today` pins the date the age rule reads (tests); production uses India's today.
 */
export function createCollector({ today = null } = {}) {
  const items = []
  const counts = {}
  const kept = {}
  return {
    add(kind, row) {
      const found = atToday(today, () => checkRecord(kind, row))
      if (!found.length) return
      counts[kind] = (counts[kind] ?? 0) + found.length
      for (const item of found) {
        if ((kept[kind] ?? 0) >= MAX_ITEMS_PER_KIND) break
        kept[kind] = (kept[kind] ?? 0) + 1
        items.push(item)
      }
    },
    result: (scannedAt = new Date().toISOString()) => ({ items, counts, scannedAt }),
  }
}
