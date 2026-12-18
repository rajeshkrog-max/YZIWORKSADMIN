// Businesses (spec 0012): sign up, details, requirements, and the admin approval queue.
import { mpFetch } from './marketplaceApi'

/** → { business } (null when this person has none). */
export const getMyBusiness = () => mpFetch('/api/marketplace/me/business')
export const signUpBusiness = (body) => mpFetch('/api/marketplace/me/business', { method: 'POST', json: body })
export const saveMyBusiness = ({ version, data }) => mpFetch('/api/marketplace/me/business', { method: 'PUT', json: { version, data } })

export function listMyRequirements({ cursor } = {}) {
  return mpFetch(`/api/marketplace/me/requirements${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
}
export const sendRequirement = (body) => mpFetch('/api/marketplace/me/requirements', { method: 'POST', json: body })

// Admin queue
export function listEmployerRequests({ status = '', cursor } = {}) {
  const p = new URLSearchParams()
  if (status) p.set('status', status)
  if (cursor) p.set('cursor', cursor)
  return mpFetch(`/api/marketplace/hr/employer-requests?${p}`)
}
export const decideEmployer = (id, { version, to, reason }) =>
  mpFetch(`/api/marketplace/hr/employer-requests/${encodeURIComponent(id)}/status`, { method: 'POST', json: { version, to, reason } })

// Talent: people who chose to share their profile (coarse facts only)
export function browseTalent({ skill = '', availability = '', cursor } = {}) {
  const p = new URLSearchParams()
  if (skill) p.set('skill', skill)
  if (availability) p.set('availability', availability)
  if (cursor) p.set('cursor', cursor)
  return mpFetch(`/api/marketplace/me/talent?${p}`)
}
export const askForIntro = ({ opportunityId, candidateProfileId }) => mpFetch('/api/marketplace/me/talent/intro', { method: 'POST', json: { opportunityId, candidateProfileId } })
