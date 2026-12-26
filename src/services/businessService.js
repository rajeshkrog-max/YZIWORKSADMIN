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

// Spec 0014: the people on a business
export const getBusinessTeam = () => mpFetch('/api/marketplace/me/business/team')
export const inviteBusinessMember = (email) => mpFetch('/api/marketplace/me/business/team', { method: 'POST', json: { email } })
export const removeBusinessMember = (userId) => mpFetch(`/api/marketplace/me/business/team/${encodeURIComponent(userId)}`, { method: 'DELETE' })

const DRAFT_PATH = '/api/marketplace/me/requirements/draft'
/** Spec 0014: read a JD (a File, or pasted text) with AI to fill the requirement form. → { draft, matches, notes, aiOk } */
export async function draftRequirementFromJd({ file, text }) {
  if (typeof text === 'string') return mpFetch(DRAFT_PATH, { method: 'POST', raw: text, rawType: 'text/plain; charset=utf-8' })
  try {
    const res = await fetch(DRAFT_PATH, { method: 'POST', headers: { 'X-YZI-Client': 'web', 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file, credentials: 'same-origin', cache: 'no-store' })
    const data = res.headers.get('content-type')?.includes('application/json') ? await res.json().catch(() => null) : null
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 0, data: { error: 'network', message: "We couldn't reach the server. Check your connection and try again." } }
  }
}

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
