import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import { BTN_GHOST, BTN_TEXT, Field, INPUT, Notice } from '../components/marketplace/ui'
import Icon, { GoogleMark, WhatsAppMark } from '../components/marketplace/icons'
import GlassCard from '../components/sera/glass/GlassCard'
import { safeNext, useMe } from '../components/marketplace/useMe'
import { signInWithGoogle as googlePopup } from '../utils/googleAuth'
import { loadMsg91Script, openMsg91OTP } from '../utils/msg91'
import { getDemoStatus, signInWithDemoEmail, signInWithEmail, signInWithGoogleToken, signInWithPhone } from '../services/marketplaceAuthService'
import { errorMessage } from '../services/marketplaceApi'

const MOCK = import.meta.env.DEV // the developer sign in shows only on `npm run dev`
const PHONE = /^[6-9]\d{9}$/

/** Words for every sign in refusal (spec 0006 AC-20). */
function refusal(r) {
  switch (r.data?.error) {
    case 'no_account':
      return "We don't know this number yet. Add your name and email below to create your account."
    case 'phone_mismatch':
      return 'This email is linked to a different WhatsApp number. Use that number, or sign in with Google.'
    case 'google_sign_in_required':
      return 'This email is a Google account. Please use Continue with Google.'
    case 'email_not_verified':
      return 'Google says this email is not verified yet. Verify it with Google, or use WhatsApp.'
    case 'phone_not_verified':
      return "We couldn't verify your WhatsApp number. Please try again."
    case 'conflict':
      return 'This email or number already belongs to another account. Try the other sign in option, or write to support@yziworks.com.'
    case 'invalid':
      return r.data?.field === 'email' ? 'Please enter a valid email.' : r.data?.field === 'phone' ? 'Please enter a valid 10 digit WhatsApp number.' : errorMessage(r)
    default:
      return errorMessage(r)
  }
}

/** Opens the MSG91 WhatsApp OTP popup for a 10 digit number. → the token, or null if cancelled or failed. */
async function whatsAppToken(phone) {
  if (MOCK && import.meta.env.VITE_MSG91_WIDGET_ID === undefined) return 'mock-otp'
  await loadMsg91Script()
  return new Promise((resolve) => {
    openMsg91OTP({
      phone,
      onSuccess: (data) => resolve(data?.message ?? data?.reqId ?? null),
      onFailure: () => resolve(null),
    })
  })
}

export default function SignIn() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const { me } = useMe()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [phone, setPhone] = useState('')
  const [isNew, setIsNew] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [confirm, setConfirm] = useState(null) // { accessToken, phoneHint } after a confirm_phone answer
  const [mockEmail, setMockEmail] = useState('')
  const [demoOn, setDemoOn] = useState(false)
  const [demoEmail, setDemoEmail] = useState('')

  useEffect(() => {
    document.title = 'Sign in · YZI Works'
  }, [])
  useEffect(() => {
    getDemoStatus().then((r) => setDemoOn(Boolean(r.ok && r.data?.enabled)))
  }, [])
  // ?google=1: signed in with WhatsApp and sent here to prove the email with Google, so stay on the page.
  const addGoogle = params.get('google') === '1' && me?.emailVerified === false
  useEffect(() => {
    if (me && !addGoogle) navigate(next, { replace: true })
  }, [me, addGoogle, next, navigate])

  async function run(work) {
    setError('')
    setBusy(true)
    try {
      const r = await work()
      if (r?.ok) return navigate(next, { replace: true })
      if (r) {
        if (r.data?.error === 'confirm_phone') return
        if (r.data?.error === 'no_account') setIsNew(true)
        setError(refusal(r))
      }
    } finally {
      setBusy(false)
    }
  }

  const google = () =>
    run(async () => {
      let profile
      try {
        profile = await googlePopup()
      } catch {
        setError('Google sign in was closed or failed. Please try again.')
        return null
      }
      const r = await signInWithGoogleToken(profile.accessToken)
      if (r.data?.error === 'confirm_phone') setConfirm({ accessToken: profile.accessToken, phoneHint: r.data.phoneHint })
      return r
    })

  const whatsapp = (e) => {
    e.preventDefault()
    const digits = phone.replace(/\D/g, '').slice(-10)
    if (!PHONE.test(digits)) return setError('Please enter a valid 10 digit WhatsApp number.')
    if (isNew && (!name.trim() || !email.trim())) return setError('Please add your name and email.')
    return run(async () => {
      const token = await whatsAppToken(digits)
      if (!token) {
        setError("We couldn't verify your WhatsApp number. Please try again.")
        return null
      }
      return isNew
        ? signInWithEmail({ email: email.trim(), name: name.trim(), phone: digits, msg91Token: token })
        : signInWithPhone({ phone: digits, msg91Token: token })
    })
  }

  // Google found an account that holds a phone nobody confirmed: prove it with WhatsApp, or remove it.
  const confirmPhone = (e) => {
    e.preventDefault()
    const digits = phone.replace(/\D/g, '').slice(-10)
    if (!PHONE.test(digits)) return setError('Please enter the full WhatsApp number that ends in those digits.')
    return run(async () => {
      const token = await whatsAppToken(digits)
      if (!token) return null
      return signInWithGoogleToken(confirm.accessToken, { phoneAction: 'confirm', phone: digits, msg91Token: token })
    })
  }
  const removePhone = () => run(() => signInWithGoogleToken(confirm.accessToken, { phoneAction: 'remove' }))

  const GOOGLE_BTN =
    'w-full h-[50px] flex items-center justify-center gap-3 rounded-[14px] bg-fg/5 border border-fg/10 hover:bg-fg/10 hover:border-fg/25 light:bg-white/70 text-fg text-sm font-medium transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60'
  const WA_BTN =
    'w-full h-[48px] inline-flex items-center justify-center gap-2 rounded-[14px] bg-[#25D366] hover:bg-[#1ebe5b] text-white text-sm font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]/60'

  /** The +91 WhatsApp number box, the same as Sera's. */
  const phoneBox = (id, label) => (
    <Field label={label} htmlFor={id}>
      <div className="flex h-[50px] items-center rounded-[14px] border border-fg/10 bg-fg/5 pl-4 pr-3 transition-colors focus-within:border-yzi-orange/60 light:bg-white/60">
        <span className="mr-2 border-r border-fg/15 pr-2 text-sm text-fg/60">+91</span>
        <input
          id={id}
          className="min-w-0 flex-1 bg-transparent text-sm tracking-wide text-fg outline-none placeholder:text-fg/40"
          inputMode="numeric"
          autoComplete="tel-national"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="10 digit number"
        />
      </div>
    </Field>
  )

  return (
    <MpShell>
      <div className="mx-auto grid max-w-5xl items-center gap-12 lg:grid-cols-[1fr_440px]">
        <div className="hidden lg:block">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-orange-fg">YZI Works account</p>
          <h2 className="mt-3 text-4xl font-bold leading-tight tracking-tight xl:text-5xl">
            One account for{' '}
            <span className="bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple bg-clip-text text-transparent">work and Ai Sera</span>
          </h2>
          <ul className="mt-8 space-y-4 text-[15px] text-fg/70">
            {[
              ['briefcase', 'Apply to real jobs from businesses working with YZI.'],
              ['eye', 'See the company behind every job.'],
              ['sparkles', 'Use the same account for your Ai Sera interview.'],
            ].map(([icon, text]) => (
              <li key={icon} className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl border border-fg/10 bg-fg/[0.04] text-accent-orange-fg">
                  <Icon name={icon} className="h-[18px] w-[18px]" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <div className="mx-auto w-full max-w-[440px]">
          <GlassCard className="max-w-[440px]">
            <div className="text-center">
              <h1 className="text-2xl font-bold tracking-tight lg:text-[26px]">{confirm ? 'Confirm your number' : addGoogle ? 'Continue with Google' : 'Sign in'}</h1>
              <p className="mt-1.5 text-sm text-fg/60">
                {confirm ? 'One quick step to finish signing in.' : addGoogle ? `Use the Google account for ${me.email || 'your email'}. A different Google account opens a separate YZI Works account.` : next.startsWith('/jobs/') ? 'Sign in to apply. You come straight back to the job.' : 'One account for YZI Works and Meet Ai Sera.'}
              </p>
            </div>

            {error && <Notice tone="error" className="mt-6">{error}</Notice>}

            {confirm ? (
              <form onSubmit={confirmPhone} className="mt-6 space-y-4">
                <p className="text-sm leading-relaxed text-fg/75">
                  This account has the WhatsApp number ending <strong className="text-fg">{confirm.phoneHint}</strong>. Confirm it is yours, or remove it and keep only Google.
                </p>
                {phoneBox('confirm-phone', 'WhatsApp number')}
                <button type="submit" className={WA_BTN} disabled={busy}>
                  <WhatsAppMark /> Confirm with WhatsApp
                </button>
                <button type="button" className={`${BTN_GHOST} w-full`} onClick={removePhone} disabled={busy}>Remove the number</button>
              </form>
            ) : (
              <>
                <button type="button" onClick={google} disabled={busy} className={`${GOOGLE_BTN} mt-6`}>
                  {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-fg/30 border-t-fg" /> : <GoogleMark />}
                  Continue with Google
                </button>
                {!addGoogle && (
                <>
                <div className="my-5 flex items-center gap-3 text-xs text-fg/40">
                  <span className="h-px flex-1 bg-fg/10" /> or with WhatsApp <span className="h-px flex-1 bg-fg/10" />
                </div>
                <form onSubmit={whatsapp} className="space-y-4" noValidate>
                  {phoneBox('wa-phone', 'WhatsApp number')}
                  {isNew && (
                    <div className="space-y-4 rounded-2xl border border-fg/10 bg-fg/[0.03] p-4">
                      <p className="text-xs text-fg/55">New here? Tell us who you are.</p>
                      <Field label="Your full name" htmlFor="wa-name">
                        <input id="wa-name" className={INPUT} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
                      </Field>
                      <Field label="Email" htmlFor="wa-email">
                        <input id="wa-email" type="email" className={INPUT} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                      </Field>
                    </div>
                  )}
                  <button type="submit" className={WA_BTN} disabled={busy}>
                    <WhatsAppMark /> {busy ? 'Please wait…' : 'Continue with WhatsApp'}
                  </button>
                  <p className="text-center text-xs text-fg/50">We send a one time code on WhatsApp.</p>
                  <button type="button" className={`${BTN_TEXT} w-full justify-center`} onClick={() => setIsNew((v) => !v)}>
                    {isNew ? 'I already have an account' : 'New here? Add your name and email'}
                  </button>
                </form>
                </>
                )}
              </>
            )}
            {demoOn && !confirm && !addGoogle && (
              <form
                className="mt-6 space-y-3 border-t border-fg/10 pt-5"
                onSubmit={(e) => {
                  e.preventDefault()
                  run(() => signInWithDemoEmail(demoEmail.trim()))
                }}
              >
                <p className="text-center text-xs text-fg/50">Have a demo email? Type it to look around (look only, nothing is saved or sent).</p>
                <input className={INPUT} type="email" autoComplete="off" placeholder="Demo email" aria-label="Demo email" value={demoEmail} onChange={(e) => setDemoEmail(e.target.value)} />
                <button type="submit" className={`${BTN_GHOST} w-full`} disabled={busy || !demoEmail.trim()}>Open demo</button>
              </form>
            )}
          </GlassCard>
          <p className="mt-6 text-center text-xs leading-relaxed text-fg/45">
            By signing in you agree to the <Link to="/terms" className="underline underline-offset-2 hover:text-fg/70">Terms</Link>.
          </p>

          {MOCK && (
            <form
              className="mt-8 space-y-3 rounded-2xl border border-dashed border-fg/15 p-4"
              onSubmit={(e) => {
                e.preventDefault()
                run(() => signInWithGoogleToken('mock-google-token', { mockEmail, mockName: mockEmail.split('@')[0] }))
              }}
            >
              <p className="text-xs text-fg/50">Developer sign in (only on npm run dev with SERA_ALLOW_MOCK_LOGIN=1 on the backend)</p>
              <input className={INPUT} type="email" placeholder="any@email.test" value={mockEmail} onChange={(e) => setMockEmail(e.target.value)} />
              <button type="submit" className={BTN_GHOST} disabled={busy}>Sign in as this email</button>
            </form>
          )}
        </div>
      </div>
    </MpShell>
  )
}
