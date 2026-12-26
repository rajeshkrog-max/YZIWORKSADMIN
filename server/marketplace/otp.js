// The WhatsApp code check shared by sign in (routes.js) and the business phone (businessRoutes.js, spec 0013).
import { msg91 } from './deps.js'
import { MarketplaceError } from '../db/errors.js'

export const unavailable = (what) =>
  new MarketplaceError(503, { error: 'sign_in_unavailable', message: `${what} is unavailable right now. Please try again later.` })

/** Verify a MSG91 widget token for this 10 digit number. → true when MSG91 verified exactly this number. */
export async function otpVerified(env, { phone, msg91Token }) {
  const digits = String(phone ?? '').replace(/\D/g, '').slice(-10)
  if (env.SERA_ALLOW_MOCK_LOGIN === '1' && msg91Token === 'mock-otp') return true
  if (!env.MSG91_AUTH_KEY) throw unavailable('Sign in with WhatsApp')
  const otp = await msg91.verifyMsg91Token({ token: msg91Token, authKey: env.MSG91_AUTH_KEY, url: env.MSG91_VERIFY_URL || undefined })
  return otp.ok && msg91.msg91NumberMatches(otp.identifier, digits)
}
