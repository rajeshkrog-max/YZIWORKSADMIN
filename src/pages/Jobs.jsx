import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, CompanyAvatar, EmptyState, INPUT, Meta, Notice, SELECT, Skeleton } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { EXPIRED_LABEL, applyByLabel, daysLeft, formatPay, jobPath, postedLabel, workModeLabel } from '../components/marketplace/format'
import { useMe } from '../components/marketplace/useMe'
import { listJobs } from '../services/jobsService'
import { errorMessage } from '../services/marketplaceApi'
import { listPublicTags } from '../services/profileService'
import { filtersToQuery, hasFilters } from '../../netlify/lib/marketplace/jobFilters.js'
import TagSearch from '../components/marketplace/TagSearch'
import FeedJobs from '../components/marketplace/FeedJobs'

const MASK = '********'

function CompanyLine({ company }) {
  if (company === MASK) {
    return (
      <span className="inline-flex items-center gap-1.5 text-fg/50" title="Sign in to see the company">
        <span className="tracking-[0.2em]">{MASK}</span>
      </span>
    )
  }
  return <span className="truncate">{company}</span>
}

/** One job. A live job is a link; an expired one is greyed, not a link and not focusable (AC-15). */
function JobCard({ job }) {
  const pay = formatPay(job.pay)
  const where = [job.city, workModeLabel(job.workMode)].filter(Boolean).join(' · ')
  const closing = !job.expired && applyByLabel(job.applyBy)
  const urgent = !job.expired && daysLeft(job.applyBy) != null && daysLeft(job.applyBy) <= 3
  const body = (
    <>
      <div className="flex items-start gap-4">
        <CompanyAvatar name={job.company} />
        <div className="min-w-0 flex-1">
          <p className="flex text-sm text-fg/60"><CompanyLine company={job.company} /></p>
          <h3 className="mt-0.5 text-lg font-semibold leading-snug text-fg">{job.title}</h3>
        </div>
        {!job.expired && (
          <Icon name="arrowRight" className="mt-1 h-5 w-5 text-fg/25 transition group-hover:translate-x-0.5 group-hover:text-accent-orange-fg" />
        )}
      </div>
      {job.matchReason && <p className="mt-3 text-xs font-medium text-accent-orange-fg">{job.matchReason}</p>}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        <Meta icon="briefcase">{job.engagementType?.label}</Meta>
        <Meta icon="pin">{where}</Meta>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-fg/[0.07] pt-4">
        {pay ? <span className="text-[15px] font-semibold text-fg">{pay}</span> : <span className="text-sm text-fg/45">Pay on request</span>}
        {job.expired ? (
          <span className="text-sm font-medium text-fg/70">{EXPIRED_LABEL}</span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            {closing && <Badge tone={urgent ? 'warn' : 'neutral'} icon="clock">{closing}</Badge>}
            {!closing && postedLabel(job.publishedAt) && <span className="text-xs text-fg/45">{postedLabel(job.publishedAt)}</span>}
          </span>
        )}
      </div>
    </>
  )
  if (job.expired) {
    return (
      <li>
        <div aria-disabled="true" className={`${CARD} h-full select-none p-5 opacity-50 grayscale cursor-default`}>
          {body}
        </div>
      </li>
    )
  }
  return (
    <li>
      <Link
        to={jobPath(job)}
        className={`${CARD} group block h-full p-5 transition duration-200 hover:-translate-y-0.5 hover:border-yzi-orange/40 hover:shadow-[0_18px_40px_-20px_rgba(255,94,0,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60`}
      >
        {body}
      </Link>
    </li>
  )
}

function CardSkeleton() {
  return (
    <li className={`${CARD} p-5`}>
      <div className="flex gap-4">
        <Skeleton className="h-11 w-11 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-5 w-3/5" />
        </div>
      </div>
      <Skeleton className="mt-5 h-3 w-2/3" />
      <div className="mt-5 flex justify-between border-t border-fg/[0.07] pt-4">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-4 w-20" />
      </div>
    </li>
  )
}

const WORK_MODES = [
  ['on_site', 'On site'],
  ['hybrid', 'Hybrid'],
  ['remote', 'Remote'],
]
const PAY_UNITS = [
  ['day', 'a day'],
  ['month', 'a month'],
  ['hour', 'an hour'],
  ['week', 'a week'],
  ['shift', 'a shift'],
  ['task', 'a task'],
  ['project', 'a project'],
  ['year', 'a year'],
]
const SMALL_SELECT = `${SELECT.replace('w-full', 'w-auto')} py-2 pr-9 text-sm`
const SMALL_TEXT = `${INPUT.replace('w-full', 'w-36')} py-2`

/** The filters as the page holds them, read from the address (spec 0008 AC-3). */
function fromParams(params) {
  return {
    q: params.get('q') ?? '',
    type: params.get('type') ?? '',
    city: params.get('city') ?? '',
    mode: params.get('mode') ?? '',
    skills: params.getAll('skill'),
    pay: params.get('pay') ?? '',
    unit: params.get('unit') ?? '',
    forMe: params.get('for') === 'me',
  }
}

/** The two lists on the Work page: YZI's own businesses, and jobs read from other boards (spec 0016, ?feed=web). */
function WorkTabs({ web, params, setParams }) {
  const go = (toWeb) => {
    const p = new URLSearchParams()
    if (toWeb) p.set('feed', 'web')
    else if (params.get('for') === 'me') p.set('for', 'me')
    setParams(p, { replace: false })
  }
  const base = 'rounded-full px-4 py-2 text-sm font-medium transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60'
  return (
    <div role="tablist" aria-label="Where the work comes from" className="mt-6 inline-flex rounded-full border border-fg/12 bg-fg/[0.03] p-1">
      <button type="button" role="tab" aria-selected={!web} onClick={() => go(false)} className={`${base} ${!web ? 'bg-fg/10 text-fg' : 'text-fg/60 hover:text-fg'}`}>On YZI Works</button>
      <button type="button" role="tab" aria-selected={web} onClick={() => go(true)} className={`${base} ${web ? 'bg-fg/10 text-fg' : 'text-fg/60 hover:text-fg'}`}>Around the web</button>
    </div>
  )
}

export default function Jobs() {
  const [params, setParams] = useSearchParams()
  if (params.get('feed') === 'web') return <WebJobs params={params} setParams={setParams} />
  return <OwnJobs />
}

function WebJobs({ params, setParams }) {
  useEffect(() => {
    document.title = 'Jobs around the web · YZI Works'
  }, [])
  return (
    <MpShell>
      <section className="relative motion-safe:animate-rise">
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          Jobs from{' '}
          <span className="bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple bg-clip-text text-transparent">around the web</span>
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-fg/60">
          Fresh openings from across the web, updated through the day. Practice for a job with Sera, or save it for later.
        </p>
        <WorkTabs web params={params} setParams={setParams} />
      </section>
      <FeedJobs params={params} setParams={setParams} />
    </MpShell>
  )
}

function OwnJobs() {
  const { me } = useMe()
  const [params, setParams] = useSearchParams()
  const filters = fromParams(params)
  const query = params.toString()
  const [items, setItems] = useState([])
  const [next, setNext] = useState(null)
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [q, setQ] = useState(filters.q)
  const [tags, setTags] = useState({ engagement_type: [], city: [], skill: [] })
  const [picked, setPicked] = useState({})

  useEffect(() => {
    document.title = 'Find Work · YZI Works'
    // Spec 0010 AC-4: the city and skill filters list only what has public jobs.
    Promise.all(['engagement_type', 'city', 'skill'].map((k) => listPublicTags(k, { scope: k === 'engagement_type' ? '' : 'jobs', limit: 100 }))).then(([e, c, s]) =>
      setTags({ engagement_type: e.data?.items ?? [], city: c.data?.items ?? [], skill: s.data?.items ?? [] }),
    )
  }, [])

  /** Change some filters; the address is the source of truth, so a link can be shared. */
  const update = useCallback(
    (patch) => {
      const f = { ...fromParams(params), ...patch }
      setParams(filtersToQuery({ ...f, pay: f.pay && f.unit ? f.pay : '', unit: f.pay && f.unit ? f.unit : '' }), { replace: true })
    },
    [params, setParams],
  )

  // Typing searches after a short pause.
  useEffect(() => {
    if (q === filters.q) return
    const id = setTimeout(() => update({ q: q.trim() }), 350)
    return () => clearTimeout(id)
  }, [q, filters.q, update])

  // Load on every filter change, and when the person signs in or out (company names change, AC-16, AC-17).
  useEffect(() => {
    let alive = true
    listJobs({ query }).then((r) => {
      if (!alive) return
      if (r.status === 400 && r.data?.field) {
        // A stale shared link: drop the filter the server does not know, and load again (AC-6).
        const p = new URLSearchParams(query)
        const key = r.data.field === 'unit' ? 'pay' : r.data.field
        p.delete(key)
        if (key === 'pay') p.delete('unit')
        setParams(p, { replace: true })
        return
      }
      if (r.status === 401 || r.status === 422) {
        const p = new URLSearchParams(query)
        p.delete('for')
        setParams(p, { replace: true })
        return
      }
      if (!r.ok) {
        setError(errorMessage(r, "We couldn't load the opportunities. Please try again."))
        setState('error')
        return
      }
      setError('')
      setItems(r.data.items)
      setNext(r.data.nextCursor)
      setState('ready')
    })
    return () => {
      alive = false
    }
  }, [query, me?.id, setParams, attempt])

  async function loadMore() {
    setMore(true)
    const r = await listJobs({ query, cursor: next })
    setMore(false)
    if (!r.ok) return setError(errorMessage(r))
    setItems((prev) => [...prev, ...r.data.items])
    setNext(r.data.nextCursor)
  }

  const live = items.filter((j) => !j.expired)
  const closed = items.filter((j) => j.expired)
  const filtering = hasFilters({ ...filters, payUnit: filters.unit })
  const anyMasked = items.some((j) => j.company === MASK)
  const clear = () => {
    setQ('')
    setParams(filters.forMe ? 'for=me' : '', { replace: true })
  }
  // A name picked from the search is remembered; one that came in a shared link is in the loaded lists.
  const labelOf = (kind, slug) => picked[`${kind}:${slug}`] ?? tags[kind].find((t) => t.slug === slug)?.label ?? slug
  const pickTag = (kind, tag, patch) => {
    setPicked((p) => ({ ...p, [`${kind}:${tag.slug}`]: tag.label }))
    update(patch)
  }

  return (
    <MpShell>
      <section className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[70%] -translate-x-1/2 rounded-full bg-gradient-to-r from-yzi-orange/20 via-yzi-pink/15 to-yzi-blue/15 blur-3xl" />
        <div className="relative">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
            Real work from{' '}
            <span className="bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple bg-clip-text text-transparent">businesses we trust</span>
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-fg/60">
            Every opportunity here comes from a business working with YZI. Browse freely, and sign in from the top of the page when you are ready to apply.
          </p>
          <WorkTabs web={false} params={params} setParams={setParams} />

          <div className={`${CARD} mt-8 p-2 sm:p-2.5`}>
            <label className="relative block">
              <span className="sr-only">Search opportunities</span>
              <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg/40" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search by role, skill or city"
                maxLength={80}
                className={`${INPUT} border-transparent bg-transparent py-3 pl-12 text-[15px] hover:border-transparent focus:ring-0 focus:border-transparent`}
              />
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
            {me?.profileReady ? (
              <Chip on={filters.forMe} onClick={() => update({ forMe: !filters.forMe })}>
                <Icon name="sparkles" className="h-3.5 w-3.5" /> Matches for me
              </Chip>
            ) : me ? (
              <Link to="/profile?next=%2Fwork%3Ffor%3Dme" className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-fg/20 px-3.5 py-1.5 text-sm text-fg/65 hover:text-fg">
                <Icon name="sparkles" className="h-3.5 w-3.5" /> Complete your profile to see matches
              </Link>
            ) : null}
            <select aria-label="Kind of work" className={SMALL_SELECT} value={filters.type} onChange={(e) => update({ type: e.target.value })}>
              <option value="">Any kind of work</option>
              {tags.engagement_type.map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}
            </select>
            {filters.city ? (
              <Chip on onClick={() => update({ city: '' })}>
                {labelOf('city', filters.city)} <Icon name="x" className="h-3.5 w-3.5" />
              </Chip>
            ) : (
              <TagSearch kind="city" label="City" placeholder="Type a city" className={SMALL_TEXT} onPick={(t) => pickTag('city', t, { city: t.slug })} />
            )}
            <select aria-label="Work mode" className={SMALL_SELECT} value={filters.mode} onChange={(e) => update({ mode: e.target.value })}>
              <option value="">Any work mode</option>
              {WORK_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <TagSearch
              kind="skill"
              label="Add a skill"
              placeholder={filters.skills.length >= 5 ? 'Up to 5 skills' : 'Type a skill'}
              className={SMALL_TEXT}
              disabled={filters.skills.length >= 5}
              taken={filters.skills}
              onPick={(t) => pickTag('skill', t, { skills: [...filters.skills, t.slug] })}
            />
            <PayFilter key={`${filters.pay}|${filters.unit}`} pay={filters.pay} unit={filters.unit} onChange={(pay, unit) => update({ pay, unit })} />
            {filtering && (
              <button type="button" onClick={clear} className="ml-1 text-sm text-fg/55 underline-offset-4 hover:text-fg hover:underline">
                Clear filters
              </button>
            )}
          </div>
          {filters.skills.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {filters.skills.map((s) => (
                <Chip key={s} on onClick={() => update({ skills: filters.skills.filter((x) => x !== s) })}>
                  {labelOf('skill', s)} <Icon name="x" className="h-3.5 w-3.5" />
                </Chip>
              ))}
            </div>
          )}
        </div>
      </section>

      {!me && anyMasked && state === 'ready' && (
        <div className={`${CARD} mt-8 flex flex-wrap items-center gap-4 p-4 sm:px-5`}>
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-fg/[0.06] text-fg/55"><Icon name="lock" className="h-5 w-5" /></span>
          <p className="min-w-0 flex-1 text-sm text-fg/70">
            Some companies stay private until you sign in. <span className="text-fg/50">It takes a minute, with Google or WhatsApp.</span>
          </p>
        </div>
      )}

      <div className="mt-10">
        {state === 'loading' && (
          <ul className="grid gap-4 md:grid-cols-2" aria-label="Loading opportunities">
            {[0, 1, 2, 3].map((i) => <CardSkeleton key={i} />)}
          </ul>
        )}
        {state === 'error' && (
          <Notice tone="error">
            {error}{' '}
            <button type="button" className="font-medium underline underline-offset-2" onClick={() => { setState('loading'); setAttempt((a) => a + 1) }}>Try again</button>
          </Notice>
        )}
        {state === 'ready' && items.length === 0 && !filtering && !filters.forMe && (
          <EmptyState icon3d="work" title="No open opportunities right now" action={<Link to="/meet-sera" className={BTN_PRIMARY}>Get ready with AI SERA</Link>}>
            New work arrives often. While you wait, AI Sera can review your resume and match you with offers for the next one.
          </EmptyState>
        )}
        {state === 'ready' && (items.length > 0 || filtering || filters.forMe) && (
          <>
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <h2 className="text-sm font-medium text-fg/60" aria-live="polite">
                {filters.forMe ? `${live.length} ${live.length === 1 ? 'match' : 'matches'} for you` : `${live.length} open ${live.length === 1 ? 'opportunity' : 'opportunities'}${filtering ? ' match' : ''}`}
                {next && ' so far'}
              </h2>
            </div>
            {live.length > 0 ? (
              <ul className="grid gap-4 md:grid-cols-2">
                {live.map((job) => <JobCard key={job.ref} job={job} />)}
              </ul>
            ) : (
              <EmptyState
                icon="search"
                title={filters.forMe ? 'No matches yet' : 'Nothing matches yet'}
                action={
                  filters.forMe ? (
                    <div className="flex flex-wrap justify-center gap-3">
                      <Link to="/profile" className={BTN_GHOST}>Edit preferences</Link>
                      <button type="button" className={BTN_PRIMARY} onClick={() => update({ forMe: false })}>Browse all opportunities</button>
                    </div>
                  ) : (
                    <button type="button" onClick={clear} className={BTN_GHOST}>Clear filters</button>
                  )
                }
              >
                {filters.forMe ? 'New opportunities arrive often. Widening the kinds of work you want helps too.' : 'Try fewer words or another filter.'}
              </EmptyState>
            )}
            {closed.length > 0 && (
              <section className="mt-14">
                <h2 className="mb-4 text-sm font-medium text-fg/50">Recently closed</h2>
                <ul className="grid gap-4 md:grid-cols-2">
                  {closed.map((job) => <JobCard key={job.ref} job={job} />)}
                </ul>
              </section>
            )}
            {next && (
              <div className="mt-10 text-center">
                <button type="button" className={BTN_GHOST} onClick={loadMore} disabled={more}>
                  {more ? 'Loading…' : 'Show more opportunities'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </MpShell>
  )
}

/** Minimum pay: an amount and its unit together (AC-5). */
function PayFilter({ pay, unit, onChange }) {
  const [amount, setAmount] = useState(pay)
  const [per, setPer] = useState(unit || 'day')
  const apply = () => {
    const n = String(amount).replace(/\D/g, '')
    onChange(n ? String(Number(n)) : '', n ? per : '')
  }
  return (
    <form
      className="inline-flex items-center gap-1 rounded-xl border border-fg/12 bg-surface-2/70 pl-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        apply()
      }}
    >
      <span className="text-fg/50">Min ₹</span>
      <input aria-label="Minimum pay in rupees" inputMode="numeric" className="w-20 bg-transparent py-2 outline-none" value={amount} onChange={(e) => setAmount(e.target.value)} onBlur={apply} />
      <select aria-label="Pay unit" className="bg-transparent py-2 pr-2 text-fg/75 outline-none" value={per} onChange={(e) => { setPer(e.target.value); if (amount) onChange(String(Number(String(amount).replace(/\D/g, '')) || ''), e.target.value) }}>
        {PAY_UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </form>
  )
}
