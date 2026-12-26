// Can this typed email's domain receive mail? (spec 0013 AC-1, AC-2.) Pure: the server passes in a DNS
// resolver (`dns/promises` shape: resolveMx, resolve4, resolve6), so this file does no network work itself.
//
// Refused: a throwaway provider, a domain that does not exist or has no mail server and no address record,
// and a domain whose only mail record is the null record "." (it says it accepts no mail, RFC 7505).
// Accepted whenever the lookup fails or takes more than `timeoutMs`: a DNS fault must never block a sign in
// or a paid interview.
import { isDisposableDomain } from './disposableDomains.js'

export const EMAIL_DOMAIN_TIMEOUT_MS = 3000
const NONE = new Set(['ENODATA', 'ENOTFOUND', 'NXDOMAIN', 'NODATA'])

export const domainOf = (email) => String(email ?? '').trim().toLowerCase().split('@').pop() ?? ''

/** → records, or [] when the name has none, or throws for a real fault (timeout, server failure). */
async function records(call) {
  try {
    return (await call()) ?? []
  } catch (err) {
    if (NONE.has(err?.code)) return []
    throw err
  }
}

/** → { ok: true } | { ok: false, reason: 'disposable' | 'no_mail_server' } */
export async function checkEmailDomain(email, { resolver, timeoutMs = EMAIL_DOMAIN_TIMEOUT_MS } = {}) {
  const domain = domainOf(email)
  if (!domain.includes('.')) return { ok: false, reason: 'no_mail_server' }
  if (isDisposableDomain(domain)) return { ok: false, reason: 'disposable' }
  if (!resolver) return { ok: true }
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), timeoutMs)
  })
  const lookup = (async () => {
    const mx = await records(() => resolver.resolveMx(domain))
    if (mx.length) {
      const real = mx.filter((r) => r.exchange && r.exchange !== '.')
      return real.length ? { ok: true } : { ok: false, reason: 'no_mail_server' }
    }
    // No mail server record: mail goes to the address record (RFC 5321).
    if ((await records(() => resolver.resolve4(domain))).length) return { ok: true }
    if ((await records(() => resolver.resolve6(domain))).length) return { ok: true }
    return { ok: false, reason: 'no_mail_server' }
  })()
  try {
    return await Promise.race([lookup, timeout])
  } catch {
    return { ok: true } // fail open
  } finally {
    clearTimeout(timer)
    lookup.catch(() => {})
  }
}

export const EMAIL_DOMAIN_MESSAGE = {
  disposable: 'Please use your own email address, not a temporary one.',
  no_mail_server: "This email address can't receive mail. Please check the spelling or use another one.",
}
