// Mapping to Google's job posting fields (spec 0006 call 15), used by feature 20 (SEO for opportunity
// pages). Engagement type slugs are the tags seeded by the marketplace_core migration.

const EMPLOYMENT_TYPES = {
  full_time: 'FULL_TIME',
  part_time: 'PART_TIME',
  shift: 'PART_TIME',
  internship: 'INTERN',
  freelance: 'CONTRACTOR',
  contract: 'CONTRACTOR',
  project: 'CONTRACTOR',
  task: 'CONTRACTOR',
  temporary: 'TEMPORARY',
  hyperlocal: 'OTHER',
}

const UNIT_TEXT = { hour: 'HOUR', day: 'DAY', week: 'WEEK', month: 'MONTH', year: 'YEAR' }

/** Google `employmentType` for an engagement type slug; an unknown slug answers OTHER. */
export function toGoogleEmploymentType(slug) {
  return EMPLOYMENT_TYPES[slug] ?? 'OTHER'
}

/** Google `unitText` for a pay unit, or null for project, task and shift (no salary unit). */
export function toGoogleUnitText(payUnit) {
  return UNIT_TEXT[payUnit] ?? null
}
