// Personal fields per entity (spec 0006, "Key invariants", call 6). The activity log names a change to
// one of these without its old or new value, and erasure clears them. Keys are entity types, values are
// Prisma field names (camelCase); the log stores the snake_case column name.

export const PERSONAL_FIELDS = Object.freeze({
  file: Object.freeze(['originalName']),
  user: Object.freeze(['email', 'emailVerifiedAt', 'phone', 'googleSub', 'name', 'birthDate']),
  candidate_profile: Object.freeze(['headline', 'about', 'linkedinUrl', 'portfolioUrl', 'resumeFileId', 'location', 'pinCode']),
  guardian_consent: Object.freeze(['guardianName', 'guardianPhone']),
  application: Object.freeze(['note', 'matchReason', 'statusReason']),
  engagement: Object.freeze(['statusReason']),
  assessment_attempt: Object.freeze(['answers', 'tips']),
})

/** True when a change to `field` of `entityType` must be logged without values. */
export function isPersonalField(entityType, field) {
  return (PERSONAL_FIELDS[entityType] ?? []).includes(field)
}

/** "emailVerifiedAt" → "email_verified_at" (the column name the log stores). */
export function toColumnName(field) {
  return field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
}
