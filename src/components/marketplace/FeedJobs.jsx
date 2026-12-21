// "Around the web" on the Work page (spec 0016): jobs read from other boards, with filters kept in the address and
// page by page navigation. Every job names its board and links back to it; none of this is YZI's own listing.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BTN_GHOST, CARD, Chip, EmptyState, INPUT, Meta, Notice, SELECT, Skeleton } from './ui'
import Icon from './icons'
import { postedLabel } from './format'
import { SERA_VISITOR_PLAN, formatRupees } from '../../config/seraPricing'
import { errorMessage } from '../../services/marketplaceApi'
import { getFeedFacets, getFeedJob, listFeedJobs } from '../../services/feedJobsService'

const TYPE_LABELS = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship', temporary: 'Temporary', other: 'Other' }
const POSTED = [['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']]
const SIZES = [10, 20, 50]
const SMALL_SELECT = `${SELECT.replace('w-full', 'w-auto')} py-2 pr-9 text-sm`
const FILTER_KEYS = ['q', 'source', 'category', 'type', 'workplace', 'country', 'posted']
const REL = 'noopener noreferrer nofollow sponsored'

/** The filters, read from the address. */
function readFilters(params) {
  const f = {}
  for (const k of FILTER_KEYS) f[k] = params.get(k) ?? ''
  const limit = Number(params.get('limit'))
  f.limit = SIZES.includes(limit) ? limit : 20
  return f
}

/** The server query for the filters (the page size always, the rest only when set). */
function toQuery(f) {
  const p = new URLSearchParams()
  for (const k of FILTER_KEYS) if (f[k]) p.set(k, f[k])
  p.set('limit', String(f.limit))
  return p.toString()
}

function FeedCard({ job, onOpen }) {
  const where = [job.locationText, job.remote ? 'Remote' : ''].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ')
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(job.id)}
        className={`${CARD} group block h-full w-full p-5 text-left transition duration-200 hover:-translate-y-0.5 hover:border-yzi-orange/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm text-fg/60">{job.company ?? job.sourceLabel}</p>
            <h3 className="mt-0.5 text-lg font-semibold leading-snug text-fg">{job.title}</h3>
          </div>
          <span className="shrink-0 rounded-full border border-fg/15 px-2.5 py-0.5 text-xs text-fg/60">{job.sourceLabel}</span>
        </div>
        <p className="mt-3 line-clamp-2 text-sm text-fg/55">{job.snippet}</p>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          <Meta icon="briefcase">{job.jobType ? TYPE_LABELS[job.jobType] : ''}</Meta>
          <Meta icon="pin">{where}</Meta>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-fg/[0.07] pt-4 text-sm">
          <span className="font-medium text-fg/80">{job.salaryText ?? <span className="text-fg/40">Pay on the listing</span>}</span>
          <span className="text-xs text-fg/45">{postedLabel(job.postedAt)}</span>
        </div>
      </button>
    </li>
  )
}

function CardSkeleton() {
  return (
    <li className={`${CARD} p-5`}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-5 w-3/5" />
      <Skeleton className="mt-4 h-3 w-full" />
      <Skeleton className="mt-2 h-3 w-2/3" />
    </li>
  )
}

/** One job in full, opened from the list (the address holds ?job=<id>, so it can be shared). */
function FeedDetail({ id, onClose }) {
  const [job, setJob] = useState(null)
  const [state, setState] = useState('loading')
  const closeRef = useRef(null)
  useEffect(() => {
    let alive = true
    getFeedJob(id).then((r) => {
      if (!alive) return
      if (r.ok) {
        setJob(r.data.job)
        setState('ready')
      } else setState(r.status === 404 ? 'gone' : 'error')
    })
    return () => {
      alive = false
    }
  }, [id])
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[300] flex justify-end bg-black/55" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-label="Job details" className="h-full w-full max-w-2xl overflow-y-auto bg-pure p-6 shadow-2xl sm:p-8">
        <button ref={closeRef} type="button" onClick={onClose} className={`${BTN_GHOST} mb-6`}>
          <Icon name="x" className="h-4 w-4" /> Close
        </button>
        {state === 'loading' && <Skeleton className="h-40 w-full" />}
        {state === 'gone' && <Notice>This job is no longer listed. It may have been filled or closed on {'the board'}.</Notice>}
        {state === 'error' && <Notice tone="error">We couldn't load this job. Please try again.</Notice>}
        {state === 'ready' && job && (
          <>
            <p className="text-sm text-fg/60">{job.company ?? job.sourceLabel}</p>
            <h2 className="mt-1 text-2xl font-bold leading-snug">{job.title}</h2>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
              <Meta icon="briefcase">{job.jobType ? TYPE_LABELS[job.jobType] : ''}</Meta>
              <Meta icon="pin">{[job.locationText, job.remote ? 'Remote' : ''].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ')}</Meta>
            </div>
            {job.salaryText && <p className="mt-3 text-[15px] font-semibold">{job.salaryText}</p>}
            <p className="mt-1 text-xs text-fg/45">{postedLabel(job.postedAt)} · {job.categoryLabel}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a href={job.url} target="_blank" rel={REL} className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink px-5 py-2.5 text-sm font-semibold text-white hover:brightness-110">
                Apply on {job.sourceLabel} <Icon name="arrowRight" className="h-4 w-4" />
              </a>
              {job.practice && (
                <Link to={`/meet-sera?practice=${encodeURIComponent(job.id)}`} className={BTN_GHOST}>
                  <Icon name="sparkles" className="h-4 w-4" /> Practice
                </Link>
              )}
            </div>
            {job.practice && (
              <p className="mt-2 text-xs text-fg/50">
                Practice: a live AI interview with Sera for this job and a report on how you fit it. {formatRupees(SERA_VISITOR_PLAN.pricePaise)} each time.
              </p>
            )}
            <div className="mt-8 whitespace-pre-line text-[15px] leading-relaxed text-fg/80">{job.description}</div>
            {job.tags?.length > 0 && (
              <div className="mt-6 flex flex-wrap gap-2">
                {job.tags.slice(0, 12).map((t) => <span key={t} className="rounded-full border border-fg/12 px-2.5 py-0.5 text-xs text-fg/60">{t}</span>)}
              </div>
            )}
            <p className="mt-8 border-t border-fg/10 pt-4 text-xs leading-relaxed text-fg/45">
              Listed by{' '}
              <a href={job.sourceHome} target="_blank" rel={REL} className="underline underline-offset-2">{job.sourceLabel}</a>. YZI Works does not run this hiring: you apply on their site and they decide.
            </p>
          </>
        )}
      </aside>
    </div>
  )
}

export default function FeedJobs({ params, setParams }) {
  const filters = readFilters(params)
  const query = toQuery(filters)
  const openId = params.get('job')
  const [facets, setFacets] = useState(null)
  const [q, setQ] = useState(filters.q)
  const [total, setTotal] = useState(null)
  // The last answer, with the request it answered: a different request means the page is still loading.
  const [got, setGot] = useState({ key: null, items: [], next: null, failed: '' })
  // The cursor of every page opened so far (stack[page] reads that page), kept with the filters it belongs to,
  // so new filters start on page 1 without a stale request.
  const [nav, setNav] = useState({ query, stack: [null], page: 0 })
  const { stack, page } = nav.query === query ? nav : { stack: [null], page: 0 }
  const [attempt, setAttempt] = useState(0)
  const top = useRef(null)

  useEffect(() => {
    getFeedFacets().then((r) => r.ok && setFacets(r.data))
  }, [])

  const update = useCallback(
    (patch) => {
      const p = new URLSearchParams(params)
      for (const [k, v] of Object.entries(patch)) {
        if (v) p.set(k, String(v))
        else p.delete(k)
      }
      p.delete('job')
      setParams(p, { replace: true })
    },
    [params, setParams],
  )

  // Typing searches after a short pause.
  useEffect(() => {
    if (q === filters.q) return
    const id = setTimeout(() => update({ q: q.trim() }), 350)
    return () => clearTimeout(id)
  }, [q, filters.q, update])

  const cursor = stack[page] ?? null
  const key = `${query}|${cursor}|${attempt}`
  useEffect(() => {
    let alive = true
    listFeedJobs({ query, cursor }).then((r) => {
      if (!alive) return
      if (r.status === 400 && r.data?.field) {
        // A stale shared link: drop the filter the server does not know.
        const p = new URLSearchParams(params)
        p.delete(r.data.field)
        setParams(p, { replace: true })
        return
      }
      if (!r.ok) {
        setGot((g) => ({ ...g, key, failed: errorMessage(r, "We couldn't load the jobs. Please try again.") }))
        return
      }
      if (r.data.total != null) setTotal(r.data.total) // only the first page counts; later pages keep it
      setGot({ key, items: r.data.items, next: r.data.nextCursor, failed: '' })
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const { items, next, failed: error } = got
  const state = got.key !== key ? 'loading' : error ? 'error' : 'ready'

  const goTo = (n) => {
    setNav({ query, stack: n > page && next && stack.length <= n ? [...stack, next] : stack, page: n })
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const active = FILTER_KEYS.filter((k) => k !== 'q' && filters[k])
  const filtering = active.length > 0 || filters.q
  const clear = () => {
    setQ('')
    const p = new URLSearchParams(params)
    for (const k of FILTER_KEYS) p.delete(k)
    setParams(p, { replace: true })
  }
  const pages = total != null ? Math.max(1, Math.ceil(total / filters.limit)) : null
  const from = page * filters.limit + 1
  const to = page * filters.limit + items.length
  const label = {
    source: facets?.sources.find((s) => s.value === filters.source)?.label ?? filters.source,
    category: facets?.categories.find((c) => c.value === filters.category)?.label ?? filters.category,
    type: TYPE_LABELS[filters.type] ?? filters.type,
    workplace: filters.workplace === 'remote' ? 'Remote' : 'On site',
    country: filters.country,
    posted: POSTED.find(([v]) => v === filters.posted)?.[1] ?? filters.posted,
  }

  const close = useCallback(() => {
    const p = new URLSearchParams(params)
    p.delete('job')
    setParams(p, { replace: true })
  }, [params, setParams])

  return (
    <div ref={top} className="scroll-mt-32">
      <div className={`${CARD} mt-6 p-2 sm:p-2.5`}>
        <label className="relative block">
          <span className="sr-only">Search jobs around the web</span>
          <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg/40" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by role, skill or company"
            maxLength={80}
            className={`${INPUT} border-transparent bg-transparent py-3 pl-12 text-[15px] hover:border-transparent focus:ring-0 focus:border-transparent`}
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <select aria-label="Job board" className={SMALL_SELECT} value={filters.source} onChange={(e) => update({ source: e.target.value })}>
          <option value="">All boards</option>
          {facets?.sources.map((s) => <option key={s.value} value={s.value}>{s.label} ({s.count})</option>)}
        </select>
        <select aria-label="Field" className={SMALL_SELECT} value={filters.category} onChange={(e) => update({ category: e.target.value })}>
          <option value="">Any field</option>
          {facets?.categories.map((c) => <option key={c.value} value={c.value}>{c.label} ({c.count})</option>)}
        </select>
        <select aria-label="Kind of work" className={SMALL_SELECT} value={filters.type} onChange={(e) => update({ type: e.target.value })}>
          <option value="">Any kind of work</option>
          {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="Remote or on site" className={SMALL_SELECT} value={filters.workplace} onChange={(e) => update({ workplace: e.target.value })}>
          <option value="">Remote or on site</option>
          <option value="remote">Remote</option>
          <option value="onsite">On site</option>
        </select>
        <select aria-label="Country" className={SMALL_SELECT} value={filters.country} onChange={(e) => update({ country: e.target.value })}>
          <option value="">Any country</option>
          {facets?.countries.map((c) => <option key={c.value} value={c.value}>{c.value} ({c.count})</option>)}
          {filters.country && !facets?.countries.some((c) => c.value === filters.country) && <option value={filters.country}>{filters.country}</option>}
        </select>
        <select aria-label="Posted" className={SMALL_SELECT} value={filters.posted} onChange={(e) => update({ posted: e.target.value })}>
          <option value="">Any time</option>
          {POSTED.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {filtering && (
          <button type="button" onClick={clear} className="ml-1 text-sm text-fg/55 underline-offset-4 hover:text-fg hover:underline">
            Clear filters
          </button>
        )}
      </div>
      {active.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {active.map((k) => (
            <Chip key={k} on onClick={() => update({ [k]: '' })}>
              {label[k]} <Icon name="x" className="h-3.5 w-3.5" />
            </Chip>
          ))}
        </div>
      )}

      <div className="mt-8">
        {state === 'loading' && items.length === 0 && (
          <ul className="grid gap-4 md:grid-cols-2" aria-label="Loading jobs">
            {[0, 1, 2, 3].map((i) => <CardSkeleton key={i} />)}
          </ul>
        )}
        {state === 'error' && (
          <Notice tone="error">
            {error}{' '}
            <button type="button" className="font-medium underline underline-offset-2" onClick={() => setAttempt((a) => a + 1)}>Try again</button>
          </Notice>
        )}
        {state === 'ready' && items.length === 0 && (
          <EmptyState icon="search" title={filtering ? 'Nothing matches yet' : 'No jobs from other boards right now'} action={filtering ? <button type="button" onClick={clear} className={BTN_GHOST}>Clear filters</button> : null}>
            {filtering ? 'Try fewer words or another filter.' : 'We check these boards every hour. Please look again soon.'}
          </EmptyState>
        )}
        {items.length > 0 && state !== 'error' && (
          <div className={state === 'loading' ? 'opacity-60 transition' : 'transition'} aria-busy={state === 'loading'}>
            <h2 className="mb-4 text-sm font-medium text-fg/60" aria-live="polite">
              {total != null ? `Showing ${from}–${to} of ${total.toLocaleString('en-IN')} ${total === 1 ? 'job' : 'jobs'}` : `Showing ${from}–${to}`}
            </h2>
            <ul className="grid gap-4 md:grid-cols-2">
              {items.map((job) => <FeedCard key={job.id} job={job} onOpen={(id) => { const p = new URLSearchParams(params); p.set('job', id); setParams(p, { replace: false }) }} />)}
            </ul>
            <nav className="mt-10 flex flex-wrap items-center justify-between gap-4" aria-label="Pages">
              <button type="button" className={BTN_GHOST} disabled={page === 0 || state === 'loading'} onClick={() => goTo(page - 1)}>Previous</button>
              <span className="text-sm text-fg/60">{pages ? `Page ${page + 1} of ${pages.toLocaleString('en-IN')}` : `Page ${page + 1}`}</span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-fg/55">
                  <span>Per page</span>
                  <select className={SMALL_SELECT} value={filters.limit} onChange={(e) => update({ limit: e.target.value === '20' ? '' : e.target.value })}>
                    {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <button type="button" className={BTN_GHOST} disabled={!next || state === 'loading'} onClick={() => goTo(page + 1)}>Next</button>
              </div>
            </nav>
          </div>
        )}
      </div>
      {openId && <FeedDetail id={openId} onClose={close} />}
    </div>
  )
}
