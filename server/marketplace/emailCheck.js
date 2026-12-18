// The typed email domain check with the real DNS resolver (spec 0013). The rules live in
// netlify/lib/marketplace/emailDomain.js; this file only supplies the resolver and the developer switch.
import dns from 'node:dns/promises'
import { checkEmailDomain } from '../../netlify/lib/marketplace/emailDomain.js'

/** Tests swap `resolver` for a fake. */
export const emailCheck = { resolver: dns }

/**
 * → { ok: true } | { ok: false, reason }. Skipped on developer machines (SERA_ALLOW_MOCK_LOGIN=1, never set
 * in production) unless MARKETPLACE_EMAIL_CHECK=1, so local sign ins with made up addresses keep working.
 */
export function checkTypedEmail(env, email) {
  if (env.SERA_ALLOW_MOCK_LOGIN === '1' && env.MARKETPLACE_EMAIL_CHECK !== '1') return Promise.resolve({ ok: true })
  return checkEmailDomain(email, { resolver: emailCheck.resolver })
}
