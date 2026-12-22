// Jobs from other job boards, shown on the Work page under "Around the web" (spec 0016). Public, no sign in.
import { mpFetch } from './marketplaceApi'

/** query: the filters as an address query string; cursor: the page after the one just read. → { items, nextCursor, total } */
export function listFeedJobs({ query = '', cursor } = {}) {
  const p = new URLSearchParams(query)
  if (cursor) p.set('cursor', cursor)
  const q = p.toString()
  return mpFetch(`/api/marketplace/feed-jobs${q ? `?${q}` : ''}`)
}

export const getFeedJob = (id) => mpFetch(`/api/marketplace/feed-jobs/${encodeURIComponent(id)}`)
export const getFeedFacets = () => mpFetch('/api/marketplace/feed-jobs/facets')
/** Admins: when each board was last read. */
export const getFeedStatus = () => mpFetch('/api/marketplace/hr/feeds')

// A signed in person's saved jobs (the server answers 401 to a guest).
export const listSavedFeedJobs = () => mpFetch('/api/marketplace/feed-saves')
export const saveFeedJob = (id) => mpFetch(`/api/marketplace/feed-saves/${encodeURIComponent(id)}`, { method: 'PUT', json: {} })
export const unsaveFeedJob = (id) => mpFetch(`/api/marketplace/feed-saves/${encodeURIComponent(id)}`, { method: 'DELETE' })
