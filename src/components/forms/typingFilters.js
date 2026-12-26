// The typing filters (spec 0020, AC-2). No Zod here, so a box can filter keys on a page that loads first,
// before the field rules are needed.
import { cleanMobile } from '../../../netlify/lib/fields/mobile.js'

/**
 * Phone boxes: a paste like '+91 98765-43210' becomes '9876543210'; letters never get in. No maxLength cut first.
 * Typed one key at a time it works too: '+', '+9' and '+91' stay while the country code is being typed, and a
 * number started with 91 or 0 may run to 12 or 11 digits until the prefix can be dropped (the rule then names
 * anything left over instead of the box cutting it silently).
 */
export function phoneInput(raw) {
  const s = String(raw ?? '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '')
  if (/^\+(?:9|91)?$/.test(s)) return s
  const d = cleanMobile(s).replace(/\D/g, '')
  return d.slice(0, d.startsWith('91') ? 12 : d.startsWith('0') ? 11 : 10)
}

/** OTP and job number boxes: digits only, cut to `max`. */
export const digitInput = (raw, max = 12) => String(raw ?? '').replace(/\D/g, '').slice(0, max)

/** Pay and count boxes: digits, commas and a dot only, so '12.5' stays visible and gets "Please use whole rupees". */
export const numberInput = (raw) => String(raw ?? '').replace(/[^\d.,]/g, '')

/** Access codes: letters, digits, _ and - only, upper cased. */
export const codeInput = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40)
