// The Sera login helpers the marketplace reuses (one place to import them from).
import { clientIp, createRateLimiter, verifyMsg91Token } from '../../netlify/lib/seraLogin/index.js'
import { msg91NumberMatches } from '../../netlify/lib/seraLogin/phoneSignIn.js'

export { clientIp, createRateLimiter }
export const msg91 = { verifyMsg91Token, msg91NumberMatches }
