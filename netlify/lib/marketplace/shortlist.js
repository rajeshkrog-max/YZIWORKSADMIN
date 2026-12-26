// Ranking people for a job (spec 0012 call 14). Rules, not AI: the reasons shown are the rules that fired,
// so an admin can see why someone is on top. Pure and browser safe. Hard rules drop a person (not
// available, place does not fit); the rest add points up to 100.
import { placeFits } from './matchRules.js'
import { isStale } from './availability.js'

export const POINTS = { type: 30, city: 20, remote: 10, skillEach: 10, skillMax: 30, availableNow: 10, availableSoon: 6, fresh: 5, scoreMax: 10 }

/**
 * job: { workMode, cityTagId, engagementTypeTagId, skillTagIds, startDate }
 * person: { workMode, cityTagId, typeTagIds, skillTagIds, availability, availableFrom, availabilityUpdatedAt, assessmentScore,
 *           labels: { city, types: {id: label}, skills: {id: label} } }
 * → { include: false, why } or { include: true, score, reasons }.
 */
export function scorePerson(job, person, { now = new Date() } = {}) {
  if (person.availability === 'not_available') return { include: false, why: 'not_available' }
  if (!placeFits({ jobWorkMode: job.workMode, jobCityTagId: job.cityTagId }, { workMode: person.workMode, cityTagId: person.cityTagId })) {
    return { include: false, why: 'place' }
  }
  const reasons = []
  let score = 0

  if (job.engagementTypeTagId && person.typeTagIds.includes(job.engagementTypeTagId)) {
    score += POINTS.type
    reasons.push(`Wants ${person.labels.types?.[job.engagementTypeTagId] ?? 'this kind of work'}`)
  }
  const onSite = job.workMode !== 'remote' && job.workMode !== 'any'
  if (onSite && job.cityTagId && job.cityTagId === person.cityTagId) {
    score += POINTS.city
    reasons.push(`Lives in ${person.labels.city ?? 'the city'}`)
  } else if (!onSite) {
    score += POINTS.remote
    reasons.push('Fine with remote work')
  }
  const shared = (job.skillTagIds ?? []).filter((id) => person.skillTagIds.includes(id))
  if (shared.length) {
    score += Math.min(shared.length * POINTS.skillEach, POINTS.skillMax)
    reasons.push(`${shared.length} of ${job.skillTagIds.length} skills: ${shared.map((id) => person.labels.skills?.[id] ?? '').filter(Boolean).slice(0, 3).join(', ')}`)
  }
  if (person.availability === 'available_now') {
    score += POINTS.availableNow
    reasons.push('Available now')
  } else if (person.availability === 'available_from' && person.availableFrom) {
    const from = new Date(person.availableFrom)
    const start = job.startDate ? new Date(job.startDate) : now
    if (from <= new Date(start.getTime() + 7 * 86400000)) {
      score += POINTS.availableSoon
      reasons.push('Free by the start date')
    }
  }
  if (person.availabilityUpdatedAt && !isStale(person.availabilityUpdatedAt, now)) score += POINTS.fresh
  else reasons.push('Availability not confirmed lately')
  if (Number.isInteger(person.assessmentScore)) {
    score += Math.round((person.assessmentScore / 100) * POINTS.scoreMax)
    reasons.push(`Check score ${person.assessmentScore}`)
  }
  return { include: true, score: Math.min(score, 100), reasons }
}
