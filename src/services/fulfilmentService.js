// Placements, payment status and notes (spec 0012). Admin and owner calls live under /hr/.
import { mpFetch } from './marketplaceApi'

export function listEngagements({ status = '', payment = '', cursor } = {}) {
  const p = new URLSearchParams()
  if (status) p.set('status', status)
  if (payment) p.set('payment', payment)
  if (cursor) p.set('cursor', cursor)
  return mpFetch(`/api/marketplace/hr/engagements?${p}`)
}
export const createEngagement = (applicationId) => mpFetch('/api/marketplace/hr/engagements', { method: 'POST', json: { applicationId } })
export const updateEngagement = (id, { version, data }) => mpFetch(`/api/marketplace/hr/engagements/${encodeURIComponent(id)}`, { method: 'PATCH', json: { version, data } })
export const moveEngagement = (id, body) => mpFetch(`/api/marketplace/hr/engagements/${encodeURIComponent(id)}/status`, { method: 'POST', json: body })
export const movePayment = (id, body) => mpFetch(`/api/marketplace/hr/engagements/${encodeURIComponent(id)}/payment`, { method: 'POST', json: body })
export const listNotes = (entityType, entityId) => mpFetch(`/api/marketplace/hr/notes?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`)
export const addNote = (entityType, entityId, body) => mpFetch('/api/marketplace/hr/notes', { method: 'POST', json: { entityType, entityId, body } })

/** The signed in candidate's or business's own placements (status and dates only). */
export const listMyEngagements = () => mpFetch('/api/marketplace/me/engagements')

// Matching, introductions and the people view (admins and owners)
export const getMatches = (ref) => mpFetch(`/api/marketplace/hr/jobs/${encodeURIComponent(ref)}/matches`)
export const shortlistPerson = (ref, { candidateProfileId, matchReason }) =>
  mpFetch(`/api/marketplace/hr/jobs/${encodeURIComponent(ref)}/shortlist`, { method: 'POST', json: { candidateProfileId, matchReason } })
export const listIntroductions = () => mpFetch('/api/marketplace/hr/introductions')
export function listPeople({ availability = '', stale = false } = {}) {
  const p = new URLSearchParams()
  if (availability) p.set('availability', availability)
  if (stale) p.set('stale', '1')
  return mpFetch(`/api/marketplace/hr/people?${p}`)
}

/** Daily counts from our own database (admins and owners). */
export const getUsage = (days = 30) => mpFetch(`/api/marketplace/hr/usage?days=${Number(days)}`)

/** Saved records that break a field rule (admins and owners, spec 0020 AC-14). Read only. */
export const getDataCheck = () => mpFetch('/api/marketplace/hr/data-check')
