// Availability upkeep (spec 0012 call 13). Pure and browser safe: the server and My Work use the same
// labels, the same input rule and the same idea of "this is getting old".
export const AVAILABILITY_OPTIONS = [
  ['available_now', 'Available now'],
  ['available_from', 'From a date'],
  ['not_available', 'Not available'],
]
export const AVAILABILITY_LABELS = Object.fromEntries(AVAILABILITY_OPTIONS)
export const STALE_AFTER_DAYS = 30

export function isStale(updatedAt, now = Date.now()) {
  if (!updatedAt) return true
  return now - new Date(updatedAt).getTime() > STALE_AFTER_DAYS * 24 * 60 * 60 * 1000
}

/** → { ok: true, value: { availability, availableFrom } } or { ok: false, field }. */
export function readAvailabilityInput(body, today) {
  const availability = body?.availability
  if (!Object.hasOwn(AVAILABILITY_LABELS, availability ?? '')) return { ok: false, field: 'availability' }
  if (availability !== 'available_from') return { ok: true, value: { availability, availableFrom: null } }
  const day = body.availableFrom
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) return { ok: false, field: 'available_from' }
  const parsed = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) return { ok: false, field: 'available_from' }
  return { ok: true, value: { availability, availableFrom: day } }
}
