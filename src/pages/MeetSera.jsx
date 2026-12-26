import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useSeraInterview } from '../hooks/useSeraInterview'
import HeroSlider from '../components/HeroSlider'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import SeraNetworkBackground from '../components/sera/SeraNetworkBackground'
import SeraLanding from '../components/sera/SeraLanding'
import SeraMemberGate from '../components/sera/login/SeraMemberGate'
import SeraUpload from '../components/sera/SeraUpload'
import SeraPreparing from '../components/sera/SeraPreparing'
import InterviewRoom from '../components/sera/interview/InterviewRoom'
import SeraWrapup from '../components/sera/SeraWrapup'
import SeraReport from '../components/sera/SeraReport'
import SeraBlockedScreen from '../components/sera/SeraBlockedScreen'
import SeraConnectionLost from '../components/sera/SeraConnectionLost'
import SeraRestart from '../components/sera/SeraRestart'
import FloatingThemeToggle from '../theme/FloatingThemeToggle'
import { roundsFor } from '../config/seraRounds'
import { getDevTestSession } from '../services/seraAuthService'
import { clearSessionId } from '../services/seraRestoreService'
import { getFeedJob } from '../services/feedJobsService'
import { signOut } from '../services/marketplaceAuthService'
import { isDevMock } from '../services/seraMockCall'
import SeraDevPanel from '../components/sera/dev/SeraDevPanel'
import { getChosenOffer } from '../shared/seraSession'
import { usePageSeo } from '../hooks/usePageSeo'
import { PUBLIC_ROUTES_SEO } from '../config/seo'
import seraSlide1Dark from '../assets/sera_hero/slide1dark.webp'
import seraSlide2Dark from '../assets/sera_hero/slide2dark.webp'
import seraSlide3Dark from '../assets/sera_hero/slide3dark.webp'
import seraSlide4Dark from '../assets/sera_hero/slide4dark.webp'
import seraSlide1Light from '../assets/sera_hero/slide1light.webp'
import seraSlide2Light from '../assets/sera_hero/slide2light.webp'
import seraSlide3Light from '../assets/sera_hero/slide3light.webp'
import seraSlide4Light from '../assets/sera_hero/slide4light.webp'
import seraPhoneDark1 from '../assets/phone/sera-dark-1.webp'
import seraPhoneDark2 from '../assets/phone/sera-dark-2.webp'
import seraPhoneDark3 from '../assets/phone/sera-dark-3.webp'
import seraPhoneDark4 from '../assets/phone/sera-dark-4.webp'
import seraPhoneLight1 from '../assets/phone/sera-light-1.webp'
import seraPhoneLight2 from '../assets/phone/sera-light-2.webp'
import seraPhoneLight3 from '../assets/phone/sera-light-3.webp'
import seraPhoneLight4 from '../assets/phone/sera-light-4.webp'

// Same index = same slide; the theme picks the set. Always 4.
// New User-only pay screen (route 'visitor'), loaded on demand so students never download the
// payment code (Razorpay loader, pricing, payment service).
const SeraPay = lazy(() => import('../components/sera/pay/SeraPay'))
// The older sign in card (rejoin links, and the fallback when the database is down) loads on demand, so its
// field rules (Zod, spec 0020) are not part of every page's first download.
const SeraLogin = lazy(() => import('../components/sera/login/SeraLogin'))

const SERA_DARK_SLIDES = [seraSlide1Dark, seraSlide2Dark, seraSlide3Dark, seraSlide4Dark]
const SERA_LIGHT_SLIDES = [seraSlide1Light, seraSlide2Light, seraSlide3Light, seraSlide4Light]
const SERA_DARK_PHONE_SLIDES = [seraPhoneDark1, seraPhoneDark2, seraPhoneDark3, seraPhoneDark4]
const SERA_LIGHT_PHONE_SLIDES = [seraPhoneLight1, seraPhoneLight2, seraPhoneLight3, seraPhoneLight4]

// DEV ONLY — design review of the flow screens without sign-in, upload or a call:
//   /meet-sera?preview=signin|upload|preparing|pay|interview|wrapup|report|blocked|lost
//   extras: &error=1 (signin/upload error line), &file=1 (upload: file chosen),
//           &muted=1 (interview), &variant=incomplete|error|gaps (report states;
//           gaps = a skill with no evidence + a cut-short round), &route=visitor
//           &practice=1 (a Practice for one job)
//           interview: &round=screening|offer|hr|final, &turn=sera-speaking|your-turn|wrapping-up,
//                      &connecting=1 (HR → Final hand-over)
// import.meta.env.DEV is replaced with `false` in production builds, so this
// data and the preview branch below are removed from the shipped bundle.
const PREVIEW = import.meta.env.DEV
  ? {
      screens: ['signin', 'upload', 'preparing', 'pay', 'interview', 'wrapup', 'report', 'restart', 'blocked', 'lost'],
      resumeFile: { name: 'Priya_Sharma_Resume.pdf', size: 245760 },
    }
  : null

const noop = () => {}

// Screens where a call is starting, live or ending: no Sign Out there.
const SIGN_OUT_HIDDEN_ON = ['preparing', 'interview', 'wrapup']

const SERA_SLIDE_ALTS = [
  'Meet AI Sera — AI-powered resume review and matching',
  'Three short voice interview rounds with Sera, Vinit, and Sonia',
  'Detailed PDF report highlighting interview strengths and gaps',
  'Flexible work preparation built around your resume and goals',
]

function MeetSera() {
  usePageSeo(PUBLIC_ROUTES_SEO['/meet-sera'])
  // Practice (spec 0016): /meet-sera?practice=<job id> opens the sign in for ONE real job from the job feed. The saved session of
  // this tab is dropped BEFORE the hook looks for it, and the address is cleaned so a refresh does not start over.
  const [practiceId] = useState(() => {
    if (typeof window === 'undefined') return null
    const id = new URLSearchParams(window.location.search).get('practice')
    if (!id) return null
    clearSessionId()
    window.history.replaceState(null, '', window.location.pathname)
    return id
  })
  const [practice, setPractice] = useState(practiceId ? { jobId: practiceId, loading: true } : null)
  // Back from the one sign in page: /meet-sera?start=visitor|student opens the right start at once (spec 0017).
  const [startTab] = useState(() => {
    if (typeof window === 'undefined') return null
    const v = new URLSearchParams(window.location.search).get('start')
    if (v !== 'visitor' && v !== 'student') return null
    clearSessionId() // a deliberate start, not a refresh: do not reopen an older tab session
    window.history.replaceState(null, '', window.location.pathname)
    return v
  })
  // The older sign in card: rejoin links and codes, and the fallback when the member service is down.
  const [olderSignIn, setOlderSignIn] = useState(false)
  const sera = useSeraInterview()
  const location = useLocation()
  // Which login tab the landing opened: the campus-code line opens Student.
  const [loginTab, setLoginTab] = useState(startTab ?? 'visitor')

  // Dev preview overrides the screen and its data; otherwise `view` is the real hook.
  const params = new URLSearchParams(location.search)
  const previewScreen = PREVIEW?.screens.includes(params.get('preview')) ? params.get('preview') : null
  // DEV ONLY — ?testlogin=visitor|student signs in a fake profile and opens
  // upload (mock mode on the dev server only; see getDevTestSession).
  const testLogin = import.meta.env.DEV ? params.get('testlogin') : null
  const { completeLogin, goToSignIn, reset } = sera
  useEffect(() => {
    if (startTab) goToSignIn()
  }, [startTab, goToSignIn])
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const session = getDevTestSession(testLogin)
    if (session) completeLogin(session)
  }, [testLogin, completeLogin])

  useEffect(() => {
    if (!practiceId) return
    goToSignIn()
    let alive = true
    getFeedJob(practiceId).then((r) => {
      if (!alive) return
      setPractice(r.ok ? { jobId: practiceId, title: r.data.job.title, company: r.data.job.company ?? '' } : { jobId: practiceId, gone: r.status === 404, unavailable: r.status !== 404 })
    })
    return () => {
      alive = false
    }
  }, [practiceId, goToSignIn])

  // Rejoin after a dropped call: /meet-sera?rejoin=TOKEN (visitor link from
  // WhatsApp) opens the login with a "Continue your interview" banner.
  // DEV ONLY — ?rejoincode=CODE pre-fills the Student tab with a rejoin code.
  const rejoinToken = params.get('rejoin')
  const devRejoinCode = import.meta.env.DEV ? params.get('rejoincode') : null
  useEffect(() => {
    if (!rejoinToken && !devRejoinCode) return
    reset()
    goToSignIn()
  }, [rejoinToken, devRejoinCode, reset, goToSignIn])

  // DEV ONLY — the preview's sample data is loaded on demand, so the fixtures
  // never reach the production bundle.
  const [previewModule, setPreviewModule] = useState(null)
  useEffect(() => {
    if (!import.meta.env.DEV || !previewScreen) return
    import('../services/seraMockPreview').then((mod) => setPreviewModule(mod))
  }, [previewScreen])

  const view = previewScreen && previewModule
    ? {
        ...sera,
        screen: previewScreen,
        // DEV ONLY — sample session + report built by the real pipeline (seraMockPreview).
        session: {
          ...previewModule.previewSession({
            route: params.get('route') === 'visitor' ? 'visitor' : 'student',
            variant: params.get('variant'),
          }),
          // &practice=1: a Practice for one job (spec 0016)
          ...(params.has('practice') ? { practice: { jobId: 'preview', title: 'Senior React Developer', company: 'Acme Labs' } } : {}),
        },
        resumeFile: params.has('file') ? PREVIEW.resumeFile : null,
        incomplete: params.get('variant') === 'incomplete',
        error: params.has('error') || params.get('variant') === 'error'
          ? 'Sample error — this is how a problem message looks.'
          : null,
        busy: false,
        turnState: params.get('turn') ?? 'your-turn',
        turnElapsed: 27,
        turnSeconds: 45,
        rounds: roundsFor(),
        roundIndex: Math.max(0, roundsFor().findIndex((r) => r.id === params.get('round'))),
        connectingTo: params.has('connecting') ? roundsFor().find((r) => r.id === 'final') : null,
        roundSecondsLeft: 187,
        chooseOffer: noop,
        holdOfferTimer: noop,
        offerSecondsLeft: 38,
        muted: params.has('muted'),
        blockedMessage: null,
        goToSignIn: noop,
        completeLogin: noop,
        selectFile: noop,
        beginInterview: noop,
        startInterview: noop,
        onPaymentSuccess: noop,
        changeResume: noop,
        toggleMute: noop,
        endCallEarly: noop,
        reset: noop,
        lostInfo: { rejoinIssued: true },
        resumeSession: noop,
      }
    : sera

  // Each screen starts at the top — "Meet Sera" is clicked halfway down the landing.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [view.screen])

  // The sign in, upload, pay, report and other flow screens carry the same site header as the landing, so the
  // page never looks cut off. It is left off while a call is being set up, live or ending (22 Dec 2026).
  const showSiteBar = view.screen !== 'hero' && !SIGN_OUT_HIDDEN_ON.includes(view.screen)

  const topControls = (
    <>
      {/* AnnouncementBar (src/components/AnnouncementBar.jsx) is a global
          fixed bar at z-[200], up to ~48.8px tall on desktop / ~44.8px on
          mobile (measured, not assumed). top-16 (64px) clears it on both
          with margin — top-6 (24px) used to sit entirely inside that band,
          so the marquee's far higher z-index just won the overlap outright. */}
      <div className={`fixed left-6 z-50 flex items-center gap-3 ${showSiteBar ? 'top-[7.5rem] md:top-32' : 'top-16'}`}>
        {/* With the site bar on, its logo is the way home; without it (a call is live) the plain link stays. */}
        {!showSiteBar && (
          <Link
            to="/"
            className="px-5 py-2.5 rounded-full bg-fg/15 backdrop-blur-md border border-fg/25 text-fg text-sm hover:bg-fg/25 transition"
          >
            ← Back to YZI Works
          </Link>
        )}
        {/* Sign out = end the site sign in, forget this tab's session id and return to the landing. Hidden while a
            call is being set up or running, so it never leaves a live Vapi call behind. */}
        {view.session && !SIGN_OUT_HIDDEN_ON.includes(view.screen) && (
          <button
            type="button"
            onClick={async () => {
              // One account: signing out here signs out of Find Work too, so the next start asks again.
              await signOut()
              view.reset()
            }}
            className="px-5 py-2.5 rounded-full bg-fg/15 backdrop-blur-md border border-fg/25 text-fg text-sm hover:bg-fg/25 transition"
          >
            Sign Out
          </button>
        )}
      </div>

      <FloatingThemeToggle />
    </>
  )

  // Landing: hero slider → sales page (SeraLanding) → footer.
  if (view.screen === 'hero') {
    return (
      <div className="min-h-screen bg-surface text-fg">
        {/* The landing has the site menu; the sign in and interview screens keep their own frame (spec 0008 AC-1). */}
        <Navbar />
        <main>
          <HeroSlider
            darkSlides={SERA_DARK_SLIDES}
            lightSlides={SERA_LIGHT_SLIDES}
            darkPhoneSlides={SERA_DARK_PHONE_SLIDES}
            lightPhoneSlides={SERA_LIGHT_PHONE_SLIDES}
            phoneAspect="aspect-square"
            altLabel="Meet Sera slide"
            altTexts={SERA_SLIDE_ALTS}
          />
          <SeraLanding
            onStart={() => { setPractice(null); setLoginTab('visitor'); view.goToSignIn() }}
            onStudent={() => { setPractice(null); setLoginTab('student'); view.goToSignIn() }}
          />
        </main>
        <Footer />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-surface text-fg flex flex-col">
      <SeraNetworkBackground className="fixed inset-0 z-0" />

      {showSiteBar && <Navbar />}
      {topControls}

      {/* DEV ONLY — mock-mode controls (simulated call, payment outcomes). */}
      {import.meta.env.DEV && isDevMock() && <SeraDevPanel />}

      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-28">
        {view.screen === 'signin' && practice?.gone && (
          <div className="w-full max-w-[420px] rounded-[26px] border border-white/10 light:border-white/80 bg-card/55 light:bg-white/55 backdrop-blur-[22px] p-8 text-center">
            <h2 className="text-2xl font-bold text-fg">This job is no longer listed</h2>
            <p className="mt-2 text-sm text-fg/60">It may have been filled or closed. Pick another job to prepare for.</p>
            <Link to="/work" className="mt-6 inline-flex h-[46px] items-center justify-center rounded-full bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple px-6 text-sm font-semibold text-white hover:brightness-110">
              Back to the job list
            </Link>
          </div>
        )}
        {view.screen === 'signin' && !practice?.gone && !practice?.loading && !(rejoinToken || devRejoinCode || olderSignIn) && (
          <SeraMemberGate
            key={`${practice?.jobId ?? loginTab}`}
            tab={loginTab}
            practice={practice}
            onDone={view.completeLogin}
            onOlderSignIn={() => setOlderSignIn(true)}
          />
        )}
        {view.screen === 'signin' && !practice?.gone && !practice?.loading && (rejoinToken || devRejoinCode || olderSignIn) && (
          <Suspense fallback={null}>
            <SeraLogin
              practice={practice}
              key={rejoinToken ?? devRejoinCode ?? 'login'}
              onDone={view.completeLogin}
              onRejoin={view.resumeSession}
              rejoinToken={rejoinToken}
              initialCode={devRejoinCode}
              initialTab={loginTab}
            />
          </Suspense>
        )}

        {view.screen === 'upload' && (
          <SeraUpload
            session={view.session}
            resumeFile={view.resumeFile}
            onSelectFile={view.selectFile}
            onBegin={view.beginInterview}
            busy={view.busy}
            error={view.error}
          />
        )}

        {view.screen === 'preparing' && <SeraPreparing />}

        {view.screen === 'pay' && (
          <Suspense fallback={null}>
            <SeraPay
              session={view.session}
              fileName={view.resumeFile?.name ?? view.session?.resume.objectKey?.split('/').pop()}
              onPaymentSuccess={view.onPaymentSuccess}
              onChangeResume={view.changeResume}
            />
          </Suspense>
        )}

        {view.screen === 'interview' && (
          <InterviewRoom
            rounds={view.session?.practice ? view.rounds.map((r) => (r.id === 'offer' ? { ...r, label: 'Next round' } : r)) : view.rounds}
            practice={Boolean(view.session?.practice)}
            roundIndex={view.roundIndex}
            roundSecondsLeft={view.roundSecondsLeft}
            turnState={view.turnState}
            turnElapsed={view.turnElapsed}
            turnSeconds={view.turnSeconds}
            muted={view.muted}
            offers={view.session?.offers}
            chosenOffer={getChosenOffer(view.session)}
            onChooseOffer={view.chooseOffer}
            onTapOffer={view.holdOfferTimer}
            offerSecondsLeft={view.offerSecondsLeft}
            onToggleMute={view.toggleMute}
            onEndCall={view.endCallEarly}
            connectingTo={view.connectingTo}
          />
        )}

        {view.screen === 'restart' && <SeraRestart onRestart={view.startInterview} busy={view.busy} error={view.error} />}

        {view.screen === 'lost' && (
          <SeraConnectionLost session={view.session} rejoinIssued={view.lostInfo?.rejoinIssued ?? true} />
        )}

        {view.screen === 'wrapup' && <SeraWrapup session={view.session} reportReady={view.reportReady} />}

        {view.screen === 'report' && (
          <SeraReport
            report={view.session?.report}
            sessionId={view.session?.sessionId}
            incomplete={view.incomplete}
            error={view.error}
            onDone={view.reset}
          />
        )}

        {view.screen === 'blocked' && <SeraBlockedScreen message={view.blockedMessage} />}
      </main>
    </div>
  )
}

export default MeetSera
