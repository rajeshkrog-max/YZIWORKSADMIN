// Location reference APIs (spec 0011): states, PIN code lookup, and state-scoped town lists.
// Pure local DB queries on the server; cached in memory here for the tab lifetime.
import { mpFetch } from './marketplaceApi'

let statesCache = null
const citiesCache = new Map()

export async function listStates() {
  if (statesCache) return { ok: true, status: 200, data: { states: statesCache } }
  const r = await mpFetch('/api/marketplace/locations/states')
  if (r.ok && Array.isArray(r.data?.states)) statesCache = r.data.states
  return r
}

export function lookupPin(pin) {
  return mpFetch(`/api/marketplace/locations/pins/${encodeURIComponent(String(pin ?? '').trim())}`)
}

export async function listCitiesByState(state) {
  const key = String(state ?? '').trim()
  if (!key) return { ok: true, status: 200, data: { items: [] } }
  if (citiesCache.has(key)) return { ok: true, status: 200, data: { items: citiesCache.get(key) } }
  const p = new URLSearchParams({ kind: 'city', state: key, limit: '1000' })
  const r = await mpFetch(`/api/marketplace/tags?${p}`)
  if (r.ok && Array.isArray(r.data?.items)) citiesCache.set(key, r.data.items)
  return r
}
