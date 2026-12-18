// My Work (spec 0008, AC-14 to AC-17): the signed in person's applications and matching jobs.
import { mpFetch } from './marketplaceApi'

export function listMyApplications({ cursor } = {}) {
  return mpFetch(`/api/marketplace/me/applications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
}

/** → { availability: { availability, availableFrom, updatedAt, stale } | null } */
export function getAvailability() {
  return mpFetch('/api/marketplace/me/availability')
}
export function saveAvailability({ availability, availableFrom }) {
  return mpFetch('/api/marketplace/me/availability', { method: 'PUT', json: { availability, availableFrom } })
}

/** → { state: 'ok' | 'incomplete' | 'consent_withdrawn', missing, items } */
export function listMyMatches({ limit = 6 } = {}) {
  return mpFetch(`/api/marketplace/me/matches?limit=${Number(limit)}`)
}
