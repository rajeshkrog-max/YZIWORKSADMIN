import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import AvailabilityCard from '../components/marketplace/AvailabilityCard'
import AssessmentCard from '../components/marketplace/AssessmentCard'
import EngagementsCard from '../components/marketplace/EngagementsCard'
import SavedJobsCard from '../components/marketplace/SavedJobsCard'
import ShareButton from '../components/marketplace/ShareButton'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, CompanyAvatar, EmptyState, Notice, PageHeader, Skeleton, Spinner } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { formatDate, formatPay, jobPath, workModeLabel } from '../components/marketplace/format'
import { useMe } from '../components/marketplace/useMe'
import { isBusinessOnly } from '../components/marketplace/menuRules'
import { listMyApplications, listMyMatches } from '../services/myWorkService'
import { listMyFeedApplications } from '../services/feedJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { MISSING_LABELS } from '../../netlify/lib/marketplace/profileRules.js'
import { usePageSeo } from '../hooks/usePageSeo'
import { privatePageSeo } from '../config/seo'

const DASHBOARD_SEO = privatePageSeo('Dashboard', '/dashboard')

const STATUS_TONE = { applied: 'neutral', shortlisted: 'info', submitted_to_employer: 'info', interviewing: 'brand', selected: 'ok', rejected: 'muted', withdrawn: 'muted' }

function ProfileCard({ me }) {
  return (
    <section className={`${CARD} p-5 sm:p-6`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Your profile</h2>
        {me.profileReady ? <Badge tone="ok" icon="checkCircle">Ready</Badge> : <Badge tone="warn" icon="alert">Incomplete</Badge>}
      </div>
      {me.profileReady ? (
        <p className="mt-2 text-sm text-fg/60">You can apply to any open opportunity in one step.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-fg/60">Complete these to apply and to see opportunities that fit:</p>
          <ul className="mt-2 space-y-1 text-sm text-fg/75">
            {(me.missing ?? []).map((m) => (
              <li key={m} className="flex items-center gap-2"><Icon name="alert" className="h-3.5 w-3.5 text-amber-400 light:text-amber-600" />{MISSING_LABELS[m] ?? m}</li>
            ))}
          </ul>
        </>
      )}
      <Link to="/profile" className={`${me.profileReady ? BTN_GHOST : BTN_PRIMARY} mt-4`}>{me.profileReady ? 'Edit profile' : 'Complete my profile'}</Link>
    </section>
  )
}

function SeraCard() {
  return (
    <section className={`${CARD} relative overflow-hidden p-5 sm:p-6`}>
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-gradient-to-br from-yzi-cyan/25 to-yzi-purple/25 blur-2xl" />
      <div className="relative">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-yzi-cyan/25 to-yzi-purple/25 text-sky-300 light:text-sky-700"><Icon name="sparkles" className="h-5 w-5" /></span>
        <h2 className="mt-3 text-base font-semibold">Get Better with AI SERA</h2>
        <p className="mt-1 text-sm text-fg/60">Resume review, matching offers and a quick interview session, with a detailed report you can keep.</p>
        <Link to="/meet-sera" className={`${BTN_GHOST} mt-4`}>Meet Ai Sera <Icon name="arrowRight" /></Link>
      </div>
    </section>
  )
}

function Matches() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listMyMatches({ limit: 6 }).then((r) => (r.ok ? setData(r.data) : setError(errorMessage(r))))
  }, [])
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Opportunities for you</h2>
        {data?.state === 'ok' && data.items.length > 0 && <Link to="/work?for=me" className="text-sm font-medium text-accent-orange-fg hover:underline underline-offset-4">See all matches</Link>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => <div key={i} className={`${CARD} p-5`}><Skeleton className="h-4 w-1/3" /><Skeleton className="mt-3 h-5 w-2/3" /></div>)}
        </div>
      )}
      {data?.state === 'incomplete' && (
        <EmptyState icon3d="matches" title="Complete your profile to see matches" action={<Link to="/profile" className={BTN_PRIMARY}>Complete my profile</Link>}>
          We match opportunities to the kinds of work you want, your city and your skills.
        </EmptyState>
      )}
      {data?.state === 'consent_withdrawn' && (
        <EmptyState icon="shield" title="Matching is turned off" action={<Link to="/profile" className={BTN_GHOST}>Turn it back on</Link>}>
          You turned off consent to use your profile, so we do not match you with work. You can turn it back on in your profile.
        </EmptyState>
      )}
      {data?.state === 'ok' && data.items.length === 0 && (
        <EmptyState icon3d="matches" title="No matches yet" action={<div className="flex flex-wrap justify-center gap-3"><Link to="/profile" className={BTN_GHOST}>Edit preferences</Link><Link to="/work" className={BTN_PRIMARY}>Browse all opportunities</Link></div>}>
          New opportunities arrive often. Widening the kinds of work you want helps too.
        </EmptyState>
      )}
      {data?.state === 'ok' && data.items.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.items.map((job) => {
            const url = jobPath(job)
            const visibleCompany = job.company && job.company !== '********' ? job.company : ''
            const title = `${job.title}${visibleCompany ? ` at ${visibleCompany}` : ''} — YZI Works`
            return (
              <li key={job.ref} className="relative has-[[aria-expanded='true']]:z-30">
                <div className={`${CARD} group relative h-full p-5 transition hover:-translate-y-0.5 hover:border-yzi-orange/40 has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-yzi-orange/60`}>
                  <div className="flex items-start gap-3">
                    <CompanyAvatar name={job.company} size="sm" />
                    <Link
                      to={url}
                      data-card-link=""
                      className="min-w-0 flex-1 rounded-md focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']"
                    >
                      <p className="truncate text-xs text-fg/55">{job.company}</p>
                      <h3 className="font-semibold leading-snug transition-colors duration-200 group-hover:text-yzi-orange">{job.title}</h3>
                    </Link>
                    <div className="relative z-10 -mr-1 -mt-1">
                      <ShareButton url={url} title={title} text={`Check out this opportunity: ${title}`} jobTitle={job.title} />
                    </div>
                  </div>
                  <p className="mt-3 text-xs font-medium text-accent-orange-fg">{job.matchReason}</p>
                  <p className="mt-2 text-sm text-fg/60">{[formatPay(job.pay), [job.city, workModeLabel(job.workMode)].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

// An application made with a CV on Find Work (spec 0019) in the shape of a marketplace one, so both sit in one list.
const fromFeed = (a) => ({ id: `feed-${a.id}`, feedJobId: a.jobId, job: { title: a.title, company: a.company, listed: a.listed }, date: a.appliedAt, status: 'applied', label: 'Applied' })
const byDateDesc = (x, y) => String(y.date ?? '').localeCompare(String(x.date ?? ''))

function Applications() {
  const [native, setNative] = useState(null)
  const [feed, setFeed] = useState(null)
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  useEffect(() => {
    listMyApplications().then((r) => {
      if (!r.ok) {
        setNative([])
        return setError(errorMessage(r))
      }
      setNative(r.data.items)
      setNext(r.data.nextCursor)
    })
    // The Find Work applications are a separate list; if it fails the rest still shows.
    listMyFeedApplications().then((r) => setFeed(r.ok ? r.data.items.map(fromFeed) : []))
  }, [])
  const items = native && feed ? [...native, ...feed].sort(byDateDesc) : null
  async function loadMore() {
    setMore(true)
    const r = await listMyApplications({ cursor: next })
    setMore(false)
    if (!r.ok) return setError(errorMessage(r))
    setNative((prev) => [...prev, ...r.data.items])
    setNext(r.data.nextCursor)
  }
  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">My applications</h2>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && <Spinner label="Loading your applications" />}
      {items && items.length === 0 && !error && (
        <EmptyState icon3d="applications" title="No applications yet" action={<Link to="/work" className={BTN_PRIMARY}>Find work</Link>}>
          When you apply to an opportunity, you can follow it here.
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
              <CompanyAvatar name={a.job?.company} size="sm" />
              <div className="min-w-0 flex-1">
                {a.job?.listed ? (
                  <Link to={a.feedJobId ? `/work?job=${encodeURIComponent(a.feedJobId)}` : jobPath(a.job)} className="font-medium hover:text-accent-orange-fg">{a.job.title}</Link>
                ) : (
                  <span className="font-medium text-fg/70">{a.job?.title ?? 'An opportunity'}</span>
                )}
                <p className="truncate text-xs text-fg/50">
                  {a.job?.company}
                  {a.job && !a.job.listed && ' · No longer listed'}
                  {a.date && ` · ${formatDate(a.date)}`}
                </p>
              </div>
              <Badge tone={STATUS_TONE[a.status] ?? 'neutral'}>{a.label}</Badge>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <div className="mt-4 text-center">
          <button type="button" className={BTN_GHOST} onClick={loadMore} disabled={more}>{more ? 'Loading…' : 'Show more'}</button>
        </div>
      )}
    </section>
  )
}

export default function MyWork() {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  usePageSeo(DASHBOARD_SEO)
  useEffect(() => {
    if (!loading && !me) navigate('/signin?next=%2Fdashboard', { replace: true })
    // A business account has no worker dashboard: its home is My Requirements.
    else if (isBusinessOnly(me)) navigate('/business/requirements', { replace: true })
  }, [loading, me, navigate])
  if (!me || isBusinessOnly(me)) return <MpShell><Spinner /></MpShell>
  return (
    <MpShell>
      <PageHeader eyebrow="Dashboard" title={`Hi ${(me.name || 'there').split(' ')[0]}`} subtitle="Your profile, opportunities that fit you, and where each application stands." />
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <ProfileCard me={me} />
        <AvailabilityCard />
        <AssessmentCard />
        <SeraCard />
      </div>
      <div className="mt-12 space-y-12">
        <EngagementsCard />
        <Matches />
        <Applications />
        <SavedJobsCard />
      </div>
    </MpShell>
  )
}
