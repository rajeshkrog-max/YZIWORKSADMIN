import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import SeraWave from '../SeraWave'
import GlassBlobs from './GlassBlobs'
import StudentCodeStep from './StudentCodeStep'
import { useMe } from '../../marketplace/useMe'
import { checkStudentCode, memberLogin } from '../../../services/seraAuthService'
import { signOut } from '../../../services/marketplaceAuthService'

// One account for Sera and Find Work (spec 0017). There is no Sera sign in form: a person who is not signed in goes to the site's
// sign in page and comes straight back; a person who is signed in goes on at once. New User: nothing to type. Student: one code.
// onDone(login, { resumed }) opens the upload (or the interview this email already has). onOlderSignIn opens the old card, used
// only when the member service is down, so a database fault never takes the interview away.
const CODE_DEBOUNCE_MS = 450

function Card({ children }) {
  return (
    <div className="w-full flex flex-col items-center text-center motion-safe:animate-rise">
      <SeraWave state="idle" bleed className="w-full h-[140px] md:h-[200px] mb-6" />
      <div className="relative w-full max-w-[420px]">
        <GlassBlobs />
        <div className="relative rounded-[26px] border border-white/10 light:border-white/80 bg-card/55 light:bg-white/55 backdrop-blur-[22px] shadow-[0_24px_60px_rgba(0,0,0,0.45)] light:shadow-[0_24px_60px_rgba(76,29,149,0.14)] p-6 sm:p-8">
          {children}
        </div>
      </div>
    </div>
  )
}

function PracticePill({ practice }) {
  if (!practice) return null
  return (
    <p className="mb-4 -mt-1 inline-flex max-w-full items-center gap-2 px-3 py-1.5 rounded-full border border-yzi-orange/40 bg-yzi-orange/10 text-xs font-semibold text-accent-orange-fg">
      <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-yzi-orange" aria-hidden="true" />
      <span className="truncate">{practice.title ? `Prepare for ${practice.title}${practice.company ? ` at ${practice.company}` : ''}` : 'Prepare'}</span>
    </p>
  )
}

const PRIMARY =
  'mt-6 w-full h-[50px] rounded-full bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple text-white font-semibold transition hover:brightness-110 active:scale-[0.98] disabled:from-fg/15 disabled:via-fg/15 disabled:to-fg/15 disabled:text-fg/40 disabled:cursor-not-allowed disabled:hover:brightness-100'

export default function SeraMemberGate({ tab = 'visitor', practice = null, onDone, onOlderSignIn }) {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  const student = tab === 'student' && !practice
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [code, setCode] = useState('')
  const [codeStatus, setCodeStatus] = useState({ state: 'idle' })
  const timer = useRef(null)
  const checkId = useRef(0)
  const started = useRef(false)

  // Where the sign in page sends them back to (the Practice job or the tab is kept).
  const backTo = `/meet-sera?${practice?.jobId ? `practice=${encodeURIComponent(practice.jobId)}` : `start=${student ? 'student' : 'visitor'}`}`

  // Not signed in: the one sign in page, then straight back here.
  useEffect(() => {
    if (!loading && !me) navigate(`/signin?next=${encodeURIComponent(backTo)}`, { replace: true })
  }, [loading, me, navigate, backTo])

  const enter = async (studentCode = null) => {
    setBusy(true)
    setError(null)
    const result = await memberLogin({ route: student ? 'student' : 'visitor', studentCode, practiceJobId: practice?.jobId ?? null, me })
    if (result.ok) return onDone(result.login, { resumed: result.resumed === true })
    setBusy(false)
    if (result.signedOut) return navigate(`/signin?next=${encodeURIComponent(backTo)}`, { replace: true })
    if (result.unavailable && onOlderSignIn) return onOlderSignIn()
    setError(result.error || 'Something went wrong. Please try again.')
  }

  // New User and Practice have nothing to type: go on as soon as we know who they are.
  useEffect(() => {
    if (!me || student || started.current) return
    started.current = true
    enter()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, student])

  useEffect(() => () => clearTimeout(timer.current), [])
  const changeCode = (next) => {
    setCode(next)
    setError(null)
    clearTimeout(timer.current)
    const id = ++checkId.current
    if (next.trim().length < 4) return setCodeStatus({ state: 'idle' })
    setCodeStatus({ state: 'checking' })
    timer.current = setTimeout(async () => {
      const result = await checkStudentCode(next)
      if (id !== checkId.current) return
      if (!result.valid) setCodeStatus({ state: ['unavailable', 'expired', 'used'].includes(result.reason) ? result.reason : 'invalid' })
      else if (result.kind === 'rejoin') setCodeStatus({ state: 'rejoin' })
      else if (result.seatsLeft > 0) setCodeStatus({ state: 'valid', instituteName: result.instituteName, seatsLeft: result.seatsLeft })
      else setCodeStatus({ state: 'full' })
    }, CODE_DEBOUNCE_MS)
  }

  const switchAccount = async () => {
    await signOut()
    navigate(`/signin?next=${encodeURIComponent(backTo)}`)
  }

  if (loading || !me) {
    return (
      <Card>
        <PracticePill practice={practice} />
        <h2 className="text-2xl font-bold text-fg">Taking you to sign in</h2>
        <p className="mt-1.5 text-sm text-fg/60">One account for Sera and Find Work.</p>
        <span className="mx-auto mt-6 block h-5 w-5 rounded-full border-2 border-fg/20 border-t-yzi-orange animate-spin" aria-hidden="true" />
      </Card>
    )
  }

  const who = (
    <p className="mt-1.5 text-sm text-fg/60">
      Signed in as <span className="font-medium text-fg/85">{me.email}</span>.{' '}
      <button type="button" onClick={switchAccount} className="underline underline-offset-2 hover:text-fg">Not you?</button>
    </p>
  )

  if (!student) {
    return (
      <Card>
        <PracticePill practice={practice} />
        <h2 className="text-2xl font-bold text-fg">{error ? 'We could not open your interview' : practice ? 'Getting your preparation ready' : 'Getting your interview ready'}</h2>
        {who}
        {error ? (
          <>
            <p className="mt-4 text-sm text-red-400 light:text-red-600" role="alert">{error}</p>
            <button type="button" onClick={() => enter()} disabled={busy} className={PRIMARY}>Try again</button>
          </>
        ) : (
          <span className="mx-auto mt-6 block h-5 w-5 rounded-full border-2 border-fg/20 border-t-yzi-orange animate-spin" aria-label="Loading" />
        )}
        {onOlderSignIn && (
          <button type="button" onClick={onOlderSignIn} className="mt-5 text-xs text-fg/45 underline underline-offset-2 hover:text-fg/70">Use the older sign in</button>
        )}
      </Card>
    )
  }

  const codeOk = codeStatus.state === 'valid'
  return (
    <Card>
      <h2 className="text-2xl font-bold text-fg">Meet Sera</h2>
      {who}
      <p className="mt-4 mb-4 text-sm text-fg/60">Use the code your campus shared with you.</p>
      <StudentCodeStep code={code} status={codeStatus} locked={false} onCodeChange={changeCode} />
      {codeStatus.state === 'rejoin' && (
        <p className="mt-2 text-xs text-fg/55">
          That is a rejoin code for an interview already in progress.{' '}
          <button type="button" onClick={onOlderSignIn} className="underline underline-offset-2 hover:text-fg">Use the older sign in to continue it.</button>
        </p>
      )}
      <button type="button" onClick={() => enter(code.trim())} disabled={!codeOk || busy} className={PRIMARY}>
        {busy ? 'Signing you in…' : 'Continue'}
      </button>
      {error && <p className="mt-2 text-xs text-red-400 light:text-red-600" role="alert">{error}</p>}
    </Card>
  )
}
