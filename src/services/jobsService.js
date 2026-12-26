// The public job board (spec 0007, AC-14 to AC-20).
import { mpFetch } from './marketplaceApi'

/** query: the address query string of the filters (spec 0008 AC-3), cursor: the next page. */
export function listJobs({ cursor, query = '', signal } = {}) {
  const p = new URLSearchParams(query)
  if (cursor) p.set('cursor', cursor)
  const q = p.toString()
  return mpFetch(`/api/marketplace/jobs${q ? `?${q}` : ''}`, { signal })
}

/** refSlug is the address part, e.g. "1001-cashier-pune"; the server reads the number. */
export function getJob(refSlug) {
  return mpFetch(`/api/marketplace/jobs/${encodeURIComponent(refSlug)}`)
}

/** body: { note? }. A profile that is not ready answers 422 profile_required with `missing` (spec 0008 AC-13). */
export function applyToJob(ref, body) {
  return mpFetch(`/api/marketplace/jobs/${Number(ref)}/apply`, { method: 'POST', json: body })
}
