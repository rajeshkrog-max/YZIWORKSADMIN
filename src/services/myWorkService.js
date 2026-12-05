// My Work (spec 0008, AC-14 to AC-17): the signed in person's applications and matching jobs.
import { mpFetch } from './marketplaceApi'

export function listMyApplications({ cursor } = {}) {
  return mpFetch(`/api/marketplace/me/applications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
}

/** → { state: 'ok' | 'incomplete' | 'consent_withdrawn', missing, items } */
export function listMyMatches({ limit = 6 } = {}) {
  return mpFetch(`/api/marketplace/me/matches?limit=${Number(limit)}`)
}
