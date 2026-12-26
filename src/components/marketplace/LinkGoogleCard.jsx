import { useState } from 'react'
import { signInWithGoogle as googlePopup } from '../../utils/googleAuth'
import { linkGoogle } from '../../services/marketplaceAuthService'
import { errorMessage } from '../../services/marketplaceApi'
import { whatsAppToken } from '../../utils/whatsAppToken'
import { BTN_GHOST, CARD, Notice } from './ui'

/** Words for every refusal (spec 0013 AC-10, AC-11). */
function refusal(r) {
  switch (r.data?.error) {
    case 'google_in_use':
      return 'That Google account, or its email, already belongs to another account on YZI Works. Sign out and sign in with that Google account instead.'
    case 'sera_report_on_old_email':
      return 'Your Meet Ai Sera report is saved under the Google account you used for it. Sign in with that Google account to see it.'
    case 'role_needs_same_email':
      return 'This account has a team role, so you can only add the Google account with the same email.'
    case 'already_linked':
      return 'A Google account is already added.'
    case 'phone_not_verified':
      return "We couldn't verify your WhatsApp code. Please try again."
    case 'phone_missing':
      return 'Add and confirm your WhatsApp number first.'
    case 'google_failed':
      return 'Google sign in did not work. Please try again.'
    default:
      return errorMessage(r)
  }
}

/**
 * My profile: add a Google account to an account that signed in with WhatsApp or a typed email. The Google
 * email becomes the account email, and Google sign in then opens this same account. Shown only while no
 * Google account is added and the account has a confirmed number to send the code to.
 */
export default function LinkGoogleCard({ me }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  if (!me || me.emailVerified || !me.phone) return done ? <Notice tone="ok" className="mt-6">Your Google account is added. You can now sign in with Google or WhatsApp.</Notice> : null

  async function start() {
    setError('')
    setBusy(true)
    try {
      let accessToken
      let mockEmail
      if (import.meta.env.DEV && !import.meta.env.VITE_GOOGLE_CLIENT_ID) {
        mockEmail = window.prompt('Developer link: any test Google email')?.trim()
        if (!mockEmail) return
        accessToken = 'mock-google-token'
      } else {
        try {
          accessToken = (await googlePopup()).accessToken
        } catch {
          return setError('Google sign in was closed or failed. Please try again.')
        }
      }
      const msg91Token = await whatsAppToken(me.phone.replace(/\D/g, '').slice(-10))
      if (!msg91Token) return setError("We couldn't verify your WhatsApp number. Please try again.")
      const r = await linkGoogle(accessToken, { msg91Token, mockEmail })
      if (!r.ok) return setError(refusal(r))
      setDone(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`${CARD} mt-6 flex flex-wrap items-center gap-4 p-5`}>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">Add your Google account</h2>
        <p className="mt-1 text-sm text-fg/60">
          You joined without Google. Add one to sign in faster and keep one account. Its email becomes your account email. We send a one time code to your WhatsApp number to confirm it is you.
        </p>
        {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      </div>
      <button type="button" className={BTN_GHOST} onClick={start} disabled={busy}>{busy ? 'Working…' : 'Add Google account'}</button>
    </div>
  )
}
