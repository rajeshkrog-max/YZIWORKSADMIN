// Server side of the field rules (spec 0020). The rules themselves are the shared schemas in
// netlify/lib/fields/; this file only turns a refusal into each route family's answer, adds the cached email
// domain check (AC-7) and the log only switch (AC-16). Never logs or returns a submitted value.
import { parseForm } from '../netlify/lib/fields/parseForm.js'
import { email as emailKind } from '../netlify/lib/fields/kinds.js'
import { EMAIL_DOMAIN_MESSAGE } from '../netlify/lib/marketplace/emailDomain.js'
import { MarketplaceError } from './db/errors.js'
import { checkTypedEmail } from './marketplace/emailCheck.js'

// ---------- marketplace routes ----------

/**
 * Check a marketplace body. → the cleaned values of the keys that were sent (merge them over the body).
 * Throws the route's existing status (422 unless told otherwise) with { error: 'invalid', field, message }.
 */
export function marketplaceFields(form, body, { before = null, codes, status = 422, today = null } = {}) {
  const parsed = parseForm(form, body, { before, codes, today })
  if (!parsed.ok) throw new MarketplaceError(status, { error: 'invalid', field: parsed.field, message: parsed.message })
  return parsed.value
}

// ---------- email domains (AC-7) ----------

const DOMAIN_TTL_MS = 10 * 60_000
const domainCache = new Map() // domain → { at, result }

/** The typed email domain check, cached per domain for 10 minutes in this process. */
export async function checkEmailDomainCached(env, email, { now = Date.now } = {}) {
  const domain = String(email ?? '').split('@')[1]?.toLowerCase()
  if (!domain) return { ok: false, reason: 'invalid' }
  const hit = domainCache.get(domain)
  if (hit && now() - hit.at < DOMAIN_TTL_MS) return hit.result
  const result = await checkTypedEmail(env, email)
  domainCache.set(domain, { at: now(), result })
  if (domainCache.size > 5000) domainCache.delete(domainCache.keys().next().value)
  return result
}

/** The words for a refused domain. */
export const emailDomainMessage = (reason) => EMAIL_DOMAIN_MESSAGE?.[reason] ?? 'Please use an email address that can receive mail'

/** For a marketplace route: refuse a changed email whose domain cannot get mail. */
export async function marketplaceEmailDomain(env, email, { field = 'email', status = 422, before = null } = {}) {
  if (!email) return
  if (before && String(before).trim().toLowerCase() === String(email).trim().toLowerCase()) return
  // The shape first, so a malformed address hears "valid email", not the mail server message (AC-7).
  const shape = emailKind.safeParse(email)
  if (!shape.success) throw new MarketplaceError(status, { error: 'invalid', field, message: shape.error.issues[0]?.message ?? 'Please enter a valid email' })
  const r = await checkEmailDomainCached(env, email)
  if (!r.ok) throw new MarketplaceError(status, { error: 'invalid', field, message: emailDomainMessage(r.reason) })
}

/** Check many emails with at most `limit` lookups at a time (import). → Map(email → result). */
export async function checkEmailDomainsLimited(env, emails, limit = 5) {
  const list = [...new Set(emails.filter(Boolean))]
  const out = new Map()
  let i = 0
  const worker = async () => {
    while (i < list.length) {
      const e = list[i++]
      out.set(e, await checkEmailDomainCached(env, e))
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker))
  return out
}

export const _resetEmailDomainCache = () => domainCache.clear()

// ---------- the log only switch (AC-16) ----------

export const LOG_ONLY_FAMILIES = ['sera', 'early', 'contact']

/** The families in FIELD_RULES_LOG_ONLY (a comma list), read once at start by the caller. */
export function readLogOnly(value) {
  return new Set(
    String(value ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => LOG_ONLY_FAMILIES.includes(s)),
  )
}

/**
 * Should a refusal stand? In log only mode for this family it logs route, field and rule (never the value)
 * and lets the request through. → true when the caller must refuse.
 */
export function enforceOrLog(logOnly, family, route, parsed, log = console.warn) {
  if (parsed.ok) return false
  if (!logOnly.has(family)) return true
  log(`[field-rules] log only: ${family} ${route} field=${parsed.field} rule="${parsed.message}"`)
  return false
}
