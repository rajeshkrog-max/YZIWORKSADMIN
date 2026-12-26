// Location lookups and PIN/city validation (spec 0011).
// Reads the local copy of postal_codes and official urban localbody tags; never calls an external API.
import { INDIAN_STATES, canonicalState } from '../../netlify/lib/marketplace/indianStates.js'
import { isValidPin, suggestCityForPin } from '../../netlify/lib/marketplace/placeNames.js'
import { MarketplaceError, invalid, notFound } from './errors.js'

const townOut = (t) => ({
  id: t.id,
  slug: t.slug,
  label: t.label,
  state: t.state ?? null,
  aliases: t.searchAliases ?? [],
})

/** Canonical list of India's 28 states and 8 union territories. */
export function listStates() {
  return [...INDIAN_STATES]
}

/** Active cities/towns in one canonical State (up to 1000, sorted by label). */
export async function listCitiesByState(prisma, rawState, { q = '', limit = 1000 } = {}) {
  const state = canonicalState(rawState)
  if (!state) throw new MarketplaceError(422, { error: 'invalid', field: 'state', message: 'Please choose a valid State or Union Territory.' })
  const take = Math.min(Math.max(Number.parseInt(limit, 10) || 1000, 1), 1000)
  const text = String(q ?? '').trim().toLowerCase().slice(0, 60)
  const rows = await prisma.tag.findMany({
    where: {
      kind: 'city',
      active: true,
      state,
      ...(text
        ? {
            OR: [
              { label: { contains: text, mode: 'insensitive' } },
              { searchAliases: { has: text } },
            ],
          }
        : {}),
    },
    orderBy: { label: 'asc' },
    take,
  })
  return rows.map(townOut)
}

/**
 * Look up a 6-digit Indian PIN code.
 * Returns { pin, places: [{ state, district }], suggestedCity: { id, slug, label, state } | null }.
 * 422 on malformed PIN, 404 when not in postal_codes (the form warns and lets the user pick manually).
 */
export async function lookupPin(prisma, rawPin) {
  const pin = String(rawPin ?? '').replace(/\s/g, '')
  if (!isValidPin(pin)) {
    throw new MarketplaceError(422, { error: 'invalid', field: 'pin_code', message: 'Please enter a valid 6 digit PIN code.' })
  }
  const rows = await prisma.postalCode.findMany({
    where: { pinCode: pin },
    orderBy: [{ state: 'asc' }, { district: 'asc' }],
  })
  if (!rows.length) throw notFound()
  const states = [...new Set(rows.map((r) => r.state))]
  let suggestedCity = null
  if (states.length === 1) {
    const stateCities = await prisma.tag.findMany({
      where: { kind: 'city', active: true, state: states[0] },
      select: { id: true, slug: true, label: true, state: true, searchAliases: true },
    })
    const hit = suggestCityForPin({ pinRows: rows, stateCities })
    if (hit) suggestedCity = { id: hit.id, slug: hit.slug, label: hit.label, state: hit.state ?? null }
  }
  return {
    pin,
    places: rows.map((r) => ({ state: r.state, district: r.district })),
    suggestedCity,
  }
}

/**
 * Clean and validate an optional PIN code against a chosen city tag (spec 0011 invariants):
 *   - Returns null when blank/absent.
 *   - 422 on invalid format.
 *   - 422 when a PIN is given without a city.
 *   - When the PIN exists in postal_codes, verifies the city's State is one of the PIN's States.
 */
export async function validatePinWithCity(tx, { pinCode, cityTag, cityField = 'city_tag_id' }) {
  if (pinCode === undefined || pinCode === null || String(pinCode).trim() === '') return null
  const pin = String(pinCode).replace(/\s/g, '')
  if (!isValidPin(pin)) {
    throw new MarketplaceError(422, { error: 'invalid', field: 'pin_code', message: 'Please enter a valid 6 digit PIN code.' })
  }
  if (!cityTag) {
    throw invalid(cityField)
  }
  const rows = await tx.postalCode.findMany({ where: { pinCode: pin }, select: { state: true } })
  if (rows.length && cityTag.state) {
    const pinStates = new Set(rows.map((r) => r.state))
    if (!pinStates.has(cityTag.state)) {
      const expected = [...pinStates].join(' or ')
      throw new MarketplaceError(422, {
        error: 'invalid',
        field: 'pin_code',
        message: `That PIN code is in ${expected}, not ${cityTag.state}. Please check the PIN code or city.`,
      })
    }
  }
  return pin
}
