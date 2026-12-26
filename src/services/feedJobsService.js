// Jobs from other job boards, shown on the Work page under "Around the web" (spec 0016). Public, no sign in.
import { mpFetch } from './marketplaceApi'

/** query: the filters as an address query string; cursor: the page after the one just read. → { items, nextCursor, total } */
export function listFeedJobs({ query = '', cursor, signal } = {}) {
  const p = new URLSearchParams(query)
  if (cursor) p.set('cursor', cursor)
  const q = p.toString()
  return mpFetch(`/api/marketplace/feed-jobs${q ? `?${q}` : ''}`, { signal, cache: 'default' })
}

export const getFeedJob = (id, { signal } = {}) => mpFetch(`/api/marketplace/feed-jobs/${encodeURIComponent(id)}`, { signal, cache: 'default' })
export const getFeedFacets = ({ signal } = {}) => mpFetch('/api/marketplace/feed-jobs/facets', { signal, cache: 'default' })
/** Admins: when each board was last read. */
export const getFeedStatus = () => mpFetch('/api/marketplace/hr/feeds')

// A signed in person's saved jobs (the server answers 401 to a guest).
export const listSavedFeedJobs = () => mpFetch('/api/marketplace/feed-saves')
export const saveFeedJob = (id) => mpFetch(`/api/marketplace/feed-saves/${encodeURIComponent(id)}`, { method: 'PUT', json: {} })
export const unsaveFeedJob = (id) => mpFetch(`/api/marketplace/feed-saves/${encodeURIComponent(id)}`, { method: 'DELETE' })

// Apply with a CV for a job listed as YZI Works' own (spec 0019). The body is the PDF itself.
export const applyToFeedJob = (id, file) =>
  mpFetch(`/api/marketplace/feed-jobs/${encodeURIComponent(id)}/apply`, {
    method: 'POST',
    raw: file,
    headers: { 'x-file-name': encodeURIComponent(file.name || 'cv.pdf') },
  })
/** The jobs this person has applied for: { ids }. 401 to a guest. */
export const listFeedApplications = () => mpFetch('/api/marketplace/feed-applications')
/** The same applications with titles, for the Dashboard: { items: [{ id, jobId, title, company, listed, appliedAt }] }. 401 to a guest. */
export const listMyFeedApplications = () => mpFetch('/api/marketplace/me/feed-applications')
/** Recruiters: the applications made through the Work page. */
export const listHrFeedApplications = () => mpFetch('/api/marketplace/hr/feed-applications')
export const hrFeedApplicationCvUrl = (id) => `/api/marketplace/hr/feed-applications/${encodeURIComponent(id)}/cv`
