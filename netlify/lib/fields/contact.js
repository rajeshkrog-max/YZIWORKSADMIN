// The contact detector (spec 0020, AC-9). Pure and browser safe.
// findContact(text) → 'phone number' | 'email address' | 'link' | null

// Runs of digits joined only by spaces, dots or dashes, with an optional leading +.
const DIGIT_RUN = /\+?\d(?:[\d .-]*\d)?/g
const MOBILE = /^(?:\+?91|0)?[6-9]\d{9}$/
const LANDLINE = /^0\d{10}$/
const EMAIL = /\S+@\S+\.[a-z]{2,}/i
const SCHEME_OR_WWW = /(?:https?:\/\/|\bwww\.)/i
// A bare domain: at least 2 characters before the dot, then one of these endings, then a word end.
const BARE_DOMAIN = /\b([a-z0-9-]{2,})\.(co\.in|com|in|org|net|info|biz)\b/gi
// Tech names that look like domains.
const TECH_NAMES = new Set(['asp.net', 'vb.net', 'ado.net'])

const isPhone = (digits) => MOBILE.test(digits) || LANDLINE.test(digits)

// A pay range of two round amounts ("70000-80000", "60000 - 70000", "70000 80000") joins into 10 digits that
// look like a mobile. Two groups of 4 to 7 digits that both end in 00 are read as amounts, not a phone.
function isAmountRange(run) {
  const groups = run.trim().split(/[ .-]+/).filter(Boolean)
  return groups.length === 2 && groups.every((g) => /^\d{4,7}$/.test(g) && g.endsWith('00'))
}

function hasPhone(text) {
  for (const match of text.matchAll(DIGIT_RUN)) {
    const run = match[0]
    // The whole run with its separators taken out ("98765 43210", "+91-98765-43210").
    const joined = run.replace(/[ .-]/g, '')
    if (isPhone(joined) && !isAmountRange(run)) return true
    // A solid number inside a longer run ("9876543210 2024").
    for (const piece of run.split(/[ .-]+/)) {
      if (piece.replace('+', '').length >= 10 && isPhone(piece)) return true
    }
  }
  return false
}

function hasLink(text) {
  if (SCHEME_OR_WWW.test(text)) return true
  for (const m of text.matchAll(BARE_DOMAIN)) {
    if (!TECH_NAMES.has(m[0].toLowerCase())) return true
  }
  return false
}

/** What kind of contact detail `text` holds, or null. Email is checked before link so 'a@b.com' reads as an email. */
export function findContact(text) {
  const s = String(text ?? '')
  if (!s) return null
  if (EMAIL.test(s)) return 'email address'
  if (hasPhone(s)) return 'phone number'
  if (hasLink(s)) return 'link'
  return null
}
