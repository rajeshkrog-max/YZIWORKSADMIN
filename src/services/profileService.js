// A candidate's own profile, consents and the public tag lists (spec 0008, AC-7 to AC-12).
import { mpFetch } from './marketplaceApi'

export function getMyProfile() {
  return mpFetch('/api/marketplace/me/profile')
}

/** body: the profile fields, `version` (absent on the first save), and the consent ticks. */
export function saveMyProfile(body) {
  return mpFetch('/api/marketplace/me/profile', { method: 'PUT', json: body })
}

/** purpose: 'profile_processing' | 'share_with_employers'. */
export function setMyConsent(purpose, granted) {
  return mpFetch('/api/marketplace/me/consents', { method: 'PUT', json: { purpose, granted } })
}

/** kind: 'engagement_type' | 'city' | 'skill'. scope 'jobs': only tags on public jobs (Find Work's filters, spec 0010). */
export function listPublicTags(kind, { q = '', limit = 500, scope = '' } = {}) {
  const p = new URLSearchParams({ kind, limit: String(limit) })
  if (q) p.set('q', q)
  if (scope) p.set('scope', scope)
  return mpFetch(`/api/marketplace/tags?${p}`)
}

/** Upload a PDF résumé (spec 0008 AC-12). Sent as octet-stream; the server checks it is a PDF. */
export function uploadMyResume(file) {
  // The name goes in a header, percent encoded: a query string would land in the web server's logs.
  const name = Array.from(file.name ?? '').slice(-150).join('')
  return mpFetch('/api/marketplace/me/resume', { method: 'PUT', raw: file, rawType: 'application/octet-stream', headers: { 'X-File-Name': encodeURIComponent(name) } })
}

export function removeMyResume() {
  return mpFetch('/api/marketplace/me/resume', { method: 'DELETE' })
}

export const MY_RESUME_URL = '/api/marketplace/me/resume'
