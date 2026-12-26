// Google sign in for the marketplace (spec 0007, AC-2; spec 0006 AC-20 a). Pure: the caller passes
// `fetchImpl` and the client id. The browser uses the same Google Identity Services token popup as Sera
// (src/utils/googleAuth.js, callback mode, never a redirect) and sends the access token here.
//
// Unlike Sera's verifyGoogleLogin this returns Google's account id (`sub`) and whether Google verified the
// email, because spec 0006 links one account per email and refuses an unverified Google email by name.
import { MOCK_GOOGLE_TOKEN, isValidEmail } from '../seraLogin/index.js'

const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo'
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo'

/**
 * → { ok: true, account: { email, emailVerified, sub, name } } | { ok: false, error }
 * `mockEmail` works only with `allowMock` (a developer machine, SERA_ALLOW_MOCK_LOGIN=1), never in production.
 */
export async function verifyGoogleAccount(accessToken, { fetchImpl = fetch, clientId = '', allowMock = false, mockEmail, mockName } = {}) {
  if (typeof accessToken !== 'string' || accessToken.length < 10) return { ok: false, error: 'Please sign in with Google again.' }
  if (accessToken === MOCK_GOOGLE_TOKEN) {
    if (!allowMock || !isValidEmail(mockEmail)) return { ok: false, error: 'Please sign in with Google again.' }
    const email = mockEmail.toLowerCase()
    return { ok: true, account: { email, emailVerified: true, sub: `mock-${email}`, name: String(mockName ?? '') } }
  }
  try {
    const infoRes = await fetchImpl(`${TOKENINFO_URL}?access_token=${encodeURIComponent(accessToken)}`, { signal: AbortSignal.timeout(10000) })
    if (!infoRes.ok) return { ok: false, error: 'Your Google sign-in expired. Please try again.' }
    const info = await infoRes.json()
    // The token must have been issued to this site, not to another app.
    if (!clientId || (info.aud !== clientId && info.azp !== clientId)) return { ok: false, error: 'This Google sign-in is not valid for this site.' }
    if (!isValidEmail(info.email) || typeof info.sub !== 'string' || !info.sub) return { ok: false, error: 'Please sign in with Google again.' }
    let name = ''
    const userRes = await fetchImpl(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10000) })
    if (userRes.ok) {
      const user = await userRes.json()
      name = String(user.name ?? user.given_name ?? '')
    }
    return {
      ok: true,
      account: {
        email: info.email.toLowerCase(),
        emailVerified: info.email_verified === true || info.email_verified === 'true',
        sub: info.sub,
        name,
      },
    }
  } catch {
    return { ok: false, error: "We couldn't reach Google. Please try again in a minute." }
  }
}
