// The Work list (spec 0016, 0018, 0019): two tabs. "On YZI Works" holds YZI's own jobs and the jobs we list as ours (apply here
// with a CV, spec 0019); "Around the Web" holds jobs read from other boards (apply on the job's own page). Filters are kept in
// the address and the feed jobs come page by page; YZI's own jobs are few, so they are loaded once and slotted into the page
// their date belongs to. Every feed job can be opened (More), prepared for with Sera (Prepare), applied for (Apply) or saved
// (Save, after sign in). A board's name is not shown anywhere on this screen.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BTN_GHOST, BTN_PRIMARY, CARD, Chip, CompanyAvatar, EmptyState, INPUT, Meta, Notice, SELECT, Skeleton } from './ui'
import { JobCard, MASK } from './OwnJobCard'
import Icon from './icons'
import FeedApplyDialog from './FeedApplyDialog'
import ShareButton from './ShareButton'
import { feedLocationLabel, postedLabel } from './format'
import { SERA_VISITOR_PLAN, formatRupees } from '../../config/seraPricing'
import { errorMessage } from '../../services/marketplaceApi'
import { getFeedFacets, getFeedJob, listFeedApplications, listFeedJobs, listSavedFeedJobs, saveFeedJob, unsaveFeedJob } from '../../services/feedJobsService'
import { listJobs } from '../../services/jobsService'
import { useMe } from './useMe'

const TYPE_LABELS = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship', temporary: 'Temporary', other: 'Other' }
const POSTED = [['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']]
const SIZES = [10, 20, 50]
const SMALL_SELECT = `${SELECT.replace('w-full', 'w-auto')} py-2 pr-9 text-sm`
// What each tab lists: the server maps `tab` to its internal sources so partner board names never appear in the browser.
const TABS = [['yzi', 'On YZI Works'], ['web', 'Around the Web']]
const FILTER_KEYS = ['q', 'category', 'type', 'workplace', 'country', 'posted']
const WINDOW_MS = { '24h': 86400000, '7d': 7 * 86400000, '30d': 30 * 86400000 }
// YZI's own jobs name their kind of work freely, so the kind filter reads the words of that name.
const TYPE_HINT = { full_time: /full/i, part_time: /part/i, contract: /contract/i, freelance: /freelanc|gig/i, internship: /intern/i, temporary: /temp/i }
// Short-lived per-query feed cache (matches the server's 60s Cache-Control) so toggling back between tabs is instant.
const FEED_CACHE_TTL_MS = 60_000
const FEED_CACHE_MAX = 40
const feedCache = new Map()
function readFeedCache(cacheKey) {
  const entry = feedCache.get(cacheKey)
  if (!entry) return null
  if (Date.now() - entry.at > FEED_CACHE_TTL_MS) {
    feedCache.delete(cacheKey)
    return null
  }
  return entry
}
function writeFeedCache(cacheKey, value) {
  if (feedCache.has(cacheKey)) feedCache.delete(cacheKey)
  else if (feedCache.size >= FEED_CACHE_MAX) feedCache.delete(feedCache.keys().next().value)
  feedCache.set(cacheKey, { ...value, at: Date.now() })
}

/** Does one of YZI's own jobs pass the filters the list holds? Filters a YZI job has no data for leave it out (a field) or let it in (a country: India). */
function ownPasses(job, f) {
  if (f.category) return false
  if (f.country && f.country.toLowerCase() !== 'india') return false
  if (f.workplace === 'remote' && job.workMode !== 'remote') return false
  if (f.workplace === 'onsite' && job.workMode === 'remote') return false
  if (f.type && !(TYPE_HINT[f.type]?.test(job.engagementType?.label ?? ''))) return false
  if (f.posted && !(Date.parse(job.publishedAt) >= Date.now() - WINDOW_MS[f.posted])) return false
  const hay = `${job.title} ${job.company === MASK ? '' : job.company} ${job.city ?? ''} ${job.engagementType?.label ?? ''}`.toLowerCase()
  return f.q.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word))
}

/** The filters, read from the address. */
function readFilters(params) {
  const f = {}
  for (const k of FILTER_KEYS) f[k] = params.get(k) ?? ''
  const limit = Number(params.get('limit'))
  f.limit = SIZES.includes(limit) ? limit : 20
  return f
}

/** The server query for the filters (the page size always, the rest only when set). */
function toQuery(f, tab) {
  const p = new URLSearchParams()
  p.set('tab', tab)
  for (const k of FILTER_KEYS) if (f[k]) p.set(k, f[k])
  p.set('limit', String(f.limit))
  return p.toString()
}

function SaveButton({ saved, onToggle, busy, className = '', compact = false }) {
  const [pop, setPop] = useState(false) // the bookmark springs when a save is made, not when the page loads
  return (
    <button
      type="button"
      onClick={() => {
        if (!saved) setPop(true)
        onToggle()
      }}
      disabled={busy}
      aria-pressed={saved}
      aria-label={compact ? (saved ? 'Remove from saved jobs' : 'Save this job') : undefined}
      title={compact ? (saved ? 'Saved' : 'Save') : undefined}
      className={
        compact
          ? `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition duration-200 active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-45 disabled:cursor-not-allowed ${
              saved
                ? 'border-yzi-orange/50 bg-yzi-orange/10 text-yzi-orange'
                : 'border-fg/15 bg-fg/[0.03] text-fg/70 hover:border-fg/30 hover:bg-fg/[0.06] hover:text-fg'
            } ${className}`
          : `${BTN_GHOST} ${saved ? 'border-yzi-orange/50 text-yzi-orange' : ''} ${className}`
      }
    >
      <span onAnimationEnd={() => setPop(false)} className={`inline-flex ${pop && saved ? 'motion-safe:animate-pop' : ''}`}>
        <Icon name="bookmark" className={`h-[15px] w-[15px] transition-[fill] duration-200 ${saved ? 'fill-current' : ''}`} />
      </span>
      {!compact && (saved ? 'Saved' : 'Save')}
    </button>
  )
}

function PracticeLink({ job, primary = false, className = '' }) {
  if (!job.practice) return null
  return (
    <Link
      to={`/meet-sera?practice=${encodeURIComponent(job.id)}`}
      className={`${primary ? `${BTN_PRIMARY} !px-4 sm:!px-6 ring-1 ring-white/25 shadow-[0_10px_30px_-8px_rgba(255,94,0,0.8)]` : BTN_GHOST} ${className}`}
    >
      <Icon name="sparkles" className="h-4 w-4" /> Prepare
    </Link>
  )
}

/** Apply: a job we list as YZI's own takes a CV here; a job from the web opens on its own page. */
function ApplyAction({ job, applied, onApply, signedIn, onSignInFirst, className = '' }) {
  if (job.applyVia === 'yzi') {
    return applied ? (
      <span className={`${BTN_GHOST} cursor-default text-emerald-500 ${className}`}><Icon name="check" className="h-4 w-4" /> Applied</span>
    ) : (
      <button type="button" onClick={() => onApply(job.id)} className={`${BTN_GHOST} ${className}`}>Apply</button>
    )
  }
  if (!job.url) return null
  // Apply, like Save and Prepare, needs an account: a guest signs in first and comes back to this job.
  if (!signedIn) return <button type="button" onClick={() => onSignInFirst(job.id)} className={`${BTN_GHOST} ${className}`}>Apply</button>
  return (
    <a href={job.url} target="_blank" rel="noopener noreferrer nofollow sponsored" className={`${BTN_GHOST} ${className}`}>
      Apply
    </a>
  )
}

function feedShareProps(job, tab) {
  const params = new URLSearchParams()
  if (tab === 'web') params.set('feed', 'web')
  params.set('job', job.id)
  const company = job.company && job.company !== MASK ? job.company : ''
  return {
    url: `/work?${params.toString()}`,
    title: `${job.title}${company ? ` at ${company}` : ''} — YZI Works`,
    text: `Check out this opportunity: ${job.title}${company ? ` at ${company}` : ''} on YZI Works`,
    jobTitle: job.title,
  }
}

function FeedCard({ job, tab, onOpen, saved, onToggleSave, saving, applied, onApply, signedIn, onSignInFirst, index = 0 }) {
  const where = feedLocationLabel(job)
  const shareProps = feedShareProps(job, tab)
  return (
    <li
      style={{ '--i': Math.min(index, 9) }}
      className={`${CARD} group relative flex h-full flex-col p-4 sm:p-5 motion-safe:animate-rise transition duration-300 ease-out hover:-translate-y-1 hover:border-yzi-orange/40 hover:shadow-[0_22px_44px_-22px_rgba(255,94,0,0.38)] has-[[aria-expanded='true']]:z-30`}
    >
      <div className="flex items-start gap-3.5 sm:gap-4">
        <CompanyAvatar name={job.company || job.title} />
        <div className="min-w-0 flex-1">
          {job.company && <p className="truncate text-sm text-fg/60">{job.company}</p>}
          <h3 className="mt-0.5 text-[17px] sm:text-lg font-semibold leading-snug text-fg transition-colors duration-200 group-hover:text-yzi-orange">{job.title}</h3>
        </div>
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-fg/55">{job.snippet}</p>
      <div className="mt-3.5 sm:mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        <Meta icon="briefcase">{job.jobType ? TYPE_LABELS[job.jobType] : ''}</Meta>
        <Meta icon="pin">{where}</Meta>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-fg/[0.07] pt-3.5 sm:pt-4 text-sm">
        <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
          <span className="block truncate font-medium text-fg/80">{job.salaryText ?? <span className="text-fg/40">Pay on the listing</span>}</span>
          <span className="mt-0.5 block text-xs text-fg/45 sm:mt-0">{postedLabel(job.postedAt)}</span>
        </div>
        {/* On mobile, Share + Save sit cleanly beside pay/date so primary CTAs get one balanced row below. */}
        <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
          <ShareButton {...shareProps} />
          <SaveButton compact saved={saved} busy={saving} onToggle={() => onToggleSave(job.id)} />
        </div>
      </div>
      <div className="mt-3.5 sm:mt-4 flex items-center gap-2 sm:flex-wrap">
        <button type="button" onClick={() => onOpen(job.id)} className={`${BTN_GHOST} !px-3.5 sm:!px-4 shrink-0`}>
          More <Icon name="chevronRight" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
        </button>
        <PracticeLink job={job} primary className="flex-1 sm:flex-none" />
        <ApplyAction job={job} applied={applied} onApply={onApply} signedIn={signedIn} onSignInFirst={onSignInFirst} className="!px-3.5 sm:!px-4 shrink-0" />
        <div className="ml-auto hidden items-center gap-1.5 sm:flex">
          <ShareButton {...shareProps} />
          <SaveButton compact saved={saved} busy={saving} onToggle={() => onToggleSave(job.id)} />
        </div>
      </div>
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
function FeedDetail({ id, tab, onClose, saved, onToggleSave, saving, applied, onApply, signedIn, onSignInFirst }) {
  const [job, setJob] = useState(null)
  const [state, setState] = useState('loading')
  const closeRef = useRef(null)
  const [leaving, setLeaving] = useState(false)
  // Slide away first, then really close (a person who asked for less motion closes at once).
  const leave = useCallback(() => {
    if (leaving) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return onClose()
    setLeaving(true)
    setTimeout(onClose, 200)
  }, [leaving, onClose])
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
    const onKey = (e) => e.key === 'Escape' && leave()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [leave])
  return (
    <div className={`fixed inset-0 z-[300] flex justify-end bg-black/55 backdrop-blur-[2px] ${leaving ? 'motion-safe:animate-fade-out' : 'motion-safe:animate-fade'}`} onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <aside role="dialog" aria-modal="true" aria-label="Job details" className={`h-full w-full max-w-2xl overflow-y-auto bg-pure p-6 shadow-2xl sm:p-8 ${leaving ? 'motion-safe:animate-slide-out' : 'motion-safe:animate-slide-in'}`}>
        <button ref={closeRef} type="button" onClick={leave} className={`${BTN_GHOST} mb-6`}>
          <Icon name="x" className="h-4 w-4" /> Close
        </button>
        {state === 'loading' && <Skeleton className="h-40 w-full" />}
        {state === 'gone' && <Notice>This job is no longer listed. It may have been filled or closed.</Notice>}
        {state === 'error' && <Notice tone="error">We couldn't load this job. Please try again.</Notice>}
        {state === 'ready' && job && (
          <div className="motion-safe:animate-rise">
            {job.company && <p className="text-sm text-fg/60">{job.company}</p>}
            <h2 className="mt-1 text-2xl font-bold leading-snug">{job.title}</h2>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
              <Meta icon="briefcase">{job.jobType ? TYPE_LABELS[job.jobType] : ''}</Meta>
              <Meta icon="pin">{feedLocationLabel(job)}</Meta>
            </div>
            {job.salaryText && <p className="mt-3 text-[15px] font-semibold">{job.salaryText}</p>}
            <p className="mt-1 text-xs text-fg/45">{postedLabel(job.postedAt)} · {job.categoryLabel}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <PracticeLink job={job} primary />
              <ApplyAction job={job} applied={applied} onApply={onApply} signedIn={signedIn} onSignInFirst={onSignInFirst} />
              <SaveButton saved={saved} busy={saving} onToggle={() => onToggleSave(job.id)} />
              <ShareButton {...feedShareProps(job, tab)} compact={false} align="left" />
            </div>
            {job.practice && (
              <p className="mt-2 text-xs text-fg/50">
                Prepare: a live AI interview with Sera for this job and a report on how you fit it. {formatRupees(SERA_VISITOR_PLAN.pricePaise)} each time.
              </p>
            )}
            <div className="mt-8 whitespace-pre-line text-[15px] leading-relaxed text-fg/80">{job.description}</div>
            {job.tags?.length > 0 && (
              <div className="mt-6 flex flex-wrap gap-2">
                {job.tags.slice(0, 12).map((t) => <span key={t} className="rounded-full border border-fg/12 px-2.5 py-0.5 text-xs text-fg/60">{t}</span>)}
              </div>
            )}
            <p className="mt-8 border-t border-fg/10 pt-4 text-xs leading-relaxed text-fg/45">
              {job.applyVia === 'yzi'
                ? 'Prepare shows how you fit this job. Apply sends your CV to our recruiter.'
                : 'This is a listing we found on the web, not a YZI Works hiring. Prepare shows how you fit it; Apply opens the listing on its own page.'}
            </p>
          </div>
        )}
      </aside>
    </div>
  )
}

export default function WorkList({ params, setParams }) {
  const filters = readFilters(params)
  const tab = params.get('feed') === 'web' ? 'web' : 'yzi'
  const query = toQuery(filters, tab)
  const openId = params.get('job')
  const [facets, setFacets] = useState(null)
  const [q, setQ] = useState(filters.q)
  // The last answer, with the request, query and tab it answered so stale data from another tab never flashes or sums.
  const [got, setGot] = useState({ key: null, query: null, tab: null, items: [], next: null, total: null, endAt: null, failed: '' })
  // The cursor of every page opened so far (stack[page] reads that page), kept with the filters it belongs to,
  // so new filters start on page 1 without a stale request.
  const [nav, setNav] = useState({ query, stack: [null], page: 0, ends: {} })
  const { stack, page, ends } = nav.query === query ? nav : { stack: [null], page: 0, ends: {} }
  const [attempt, setAttempt] = useState(0)
  const top = useRef(null)
  const loadedOwnScope = useRef('')
  const { me } = useMe()
  const navigate = useNavigate()
  const location = useLocation()
  const showSaved = params.get('saved') === '1'
  const forMe = tab === 'yzi' && params.get('for') === 'me' // only YZI's own jobs that match this person's profile
  const applyId = params.get('apply')
  // YZI's own jobs, all of them (there are few). `for=me` asks the server for the matches only.
  const [own, setOwn] = useState({ items: [], ready: false })
  // The signed in person's saved jobs: the list (newest save first) and the ids for the Save buttons.
  const [saved, setSaved] = useState({ items: [], ids: new Set(), ready: false })
  const [saving, setSaving] = useState('')
  const [saveError, setSaveError] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [applied, setApplied] = useState(() => new Set()) // the jobs this person has applied for
  const signedIn = Boolean(me)

  useEffect(() => {
    if (tab === 'web') return undefined // the web tab has none of YZI's own jobs
    const ownScope = `${forMe ? 'me' : 'all'}|${me?.id ?? ''}`
    if (loadedOwnScope.current === ownScope) return undefined // already loaded for this viewer/mode; don't refetch on tab toggles
    const controller = new AbortController()
    let alive = true
    ;(async () => {
      const all = []
      let cursor = null
      for (let i = 0; i < 5; i += 1) {
        const r = await listJobs({ query: forMe ? 'for=me' : '', cursor, signal: controller.signal })
        if (!alive || r.aborted) return
        if (!r.ok) {
          if (forMe && (r.status === 401 || r.status === 422)) {
            const p = new URLSearchParams(window.location.search)
            p.delete('for')
            setParams(p, { replace: true })
            return
          }
          break
        }
        all.push(...r.data.items)
        cursor = r.data.nextCursor
        if (!cursor) break
      }
      loadedOwnScope.current = ownScope
      setOwn({ items: all, ready: true })
    })()
    return () => {
      alive = false
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forMe, me?.id, tab])

  const refreshSaved = useCallback(async () => {
    const r = await listSavedFeedJobs()
    if (r.ok) setSaved({ items: r.data.items, ids: new Set(r.data.items.map((j) => j.id)), ready: true })
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (signedIn) refreshSaved()
    else setSaved({ items: [], ids: new Set(), ready: false })
  }, [signedIn, refreshSaved])

  useEffect(() => {
    if (!signedIn) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setApplied(new Set())
      return
    }
    listFeedApplications().then((r) => r.ok && setApplied(new Set(r.data.ids)))
  }, [signedIn])

  // A guest who pressed Save goes to sign in and comes back here with save=<id>: save it now.
  const savedOnReturn = useRef('')
  const pendingSave = params.get('save')
  useEffect(() => {
    if (!signedIn || !pendingSave || savedOnReturn.current === pendingSave) return
    savedOnReturn.current = pendingSave
    saveFeedJob(pendingSave).then((r) => {
      if (!r.ok) setSaveError(errorMessage(r, "We couldn't save that job. Please try again."))
      refreshSaved()
    })
    const p = new URLSearchParams(params)
    p.delete('save')
    setParams(p, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, pendingSave])

  /** Save needs a sign in: a guest is sent to sign in and brought back to this screen. */
  const goSignIn = (extra) => {
    const p = new URLSearchParams(location.search)
    p.delete('save')
    p.delete('apply')
    for (const [k, v] of Object.entries(extra)) p.set(k, v)
    navigate(`/signin?next=${encodeURIComponent(`${location.pathname}?${p.toString()}`)}`)
  }
  const toggleSave = async (id) => {
    if (!signedIn) return goSignIn({ save: id })
    setSaving(id)
    setSaveError('')
    const r = saved.ids.has(id) ? await unsaveFeedJob(id) : await saveFeedJob(id)
    setSaving('')
    if (r.status === 401) return goSignIn({ save: id })
    if (!r.ok) return setSaveError(errorMessage(r, "We couldn't update your saved jobs. Please try again."))
    await refreshSaved()
  }
  /** Apply: a guest signs in first and comes back to the form; a signed in person gets it at once. */
  const startApply = (id) => {
    if (!signedIn) return goSignIn({ apply: id })
    const p = new URLSearchParams(params)
    p.set('apply', id)
    setParams(p, { replace: false })
  }
  const closeApply = useCallback(() => {
    const p = new URLSearchParams(window.location.search)
    p.delete('apply')
    setParams(p, { replace: true })
  }, [setParams])
  const switchTab = (t) => {
    const p = new URLSearchParams(params)
    for (const k of ['job', 'saved', 'for', 'apply', 'cursor']) p.delete(k)
    if (t === 'web') p.set('feed', 'web')
    else p.delete('feed')
    setParams(p, { replace: false })
  }
  const openJob = (id) => {
    const p = new URLSearchParams(params)
    p.set('job', id)
    setParams(p, { replace: false })
  }
  const showSavedView = (on) => {
    if (on && !signedIn) return goSignIn({ saved: '1' })
    const p = new URLSearchParams(params)
    p.delete('job')
    if (on) p.set('saved', '1')
    else p.delete('saved')
    setParams(p, { replace: false })
  }

  useEffect(() => {
    const controller = new AbortController()
    getFeedFacets({ signal: controller.signal }).then((r) => r.ok && setFacets(r.data))
    return () => controller.abort()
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

  // Typing searches after a short pause; read window.location.search when firing so switching tabs mid-debounce doesn't reset or clobber it.
  useEffect(() => {
    if (q === filters.q) return
    const id = setTimeout(() => {
      const p = new URLSearchParams(window.location.search)
      const trimmed = q.trim()
      if (trimmed) p.set('q', trimmed)
      else p.delete('q')
      p.delete('job')
      setParams(p, { replace: true })
    }, 350)
    return () => clearTimeout(id)
  }, [q, filters.q, setParams])

  const cursor = stack[page] ?? null
  const cacheKey = `${query}|${cursor ?? ''}`
  const key = `${cacheKey}|${attempt}`
  const cachedHit = !showSaved && !forMe ? readFeedCache(cacheKey) : null
  useEffect(() => {
    if (showSaved || forMe || cachedHit) return undefined
    const controller = new AbortController()
    let alive = true
    const atPage = page
    listFeedJobs({ query, cursor, signal: controller.signal }).then((r) => {
      if (!alive || r.aborted) return
      if (r.status === 400 && r.data?.field) {
        // A stale shared link: drop the filter the server does not know.
        const p = new URLSearchParams(window.location.search)
        p.delete(r.data.field)
        setParams(p, { replace: true })
        return
      }
      if (!r.ok) {
        setGot({ key, query, tab, items: [], next: null, total: null, endAt: null, failed: errorMessage(r, "We couldn't load the jobs. Please try again.") })
        return
      }
      const last = r.data.items.at(-1)
      const endAt = last ? Date.parse(last.postedAt) : null
      const nextEntry = {
        key,
        query,
        tab,
        items: r.data.items,
        next: r.data.nextCursor,
        total: r.data.total != null ? r.data.total : null,
        endAt,
        failed: '',
      }
      writeFeedCache(cacheKey, nextEntry)
      setGot((g) => ({ ...nextEntry, total: nextEntry.total ?? (g.query === query ? g.total : null) }))
      // Where this page ends in time: YZI's own jobs dated inside the page are slotted in by it.
      setNav((n) => {
        const base = n.query === query ? n : { query, stack: [null], page: 0, ends: {} }
        return { ...base, ends: { ...base.ends, [atPage]: endAt } }
      })
    })
    return () => {
      alive = false
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, Boolean(cachedHit)])
  const activeData = cachedHit ?? (got.key === key ? got : null)
  const sameTab = activeData ? true : got.tab === tab
  const sameQuery = activeData ? true : got.query === query
  const items = activeData ? activeData.items : (sameTab ? got.items : [])
  const next = activeData ? activeData.next : (sameTab ? got.next : null)
  const total = activeData
    ? (activeData.total ?? (got.query === query ? got.total : null) ?? readFeedCache(`${query}|`)?.total ?? null)
    : (sameQuery ? got.total : null)
  const error = activeData ? activeData.failed : ''
  const state = !activeData ? 'loading' : error ? 'error' : 'ready'

  const goTo = (n) => {
    const endAt = activeData?.endAt ?? ends[page] ?? null
    setNav({
      query,
      stack: n > page && next && stack.length <= n ? [...stack, next] : stack,
      page: n,
      ends: endAt != null ? { ...ends, [page]: endAt } : ends,
    })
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
  const label = {
    category: facets?.categories.find((c) => c.value === filters.category)?.label ?? filters.category,
    type: TYPE_LABELS[filters.type] ?? filters.type,
    workplace: filters.workplace === 'remote' ? 'Remote' : 'On site',
    country: filters.country,
    posted: POSTED.find(([v]) => v === filters.posted)?.[1] ?? filters.posted,
  }

  // YZI's own jobs that pass the filters, and the ones that fall inside this page's stretch of time (newest page first).
  const ownItems = tab === 'yzi' ? own.items : []
  const ownLive = ownItems.filter((j) => !j.expired && ownPasses(j, filters))
  const ownClosed = ownItems.filter((j) => j.expired && ownPasses(j, filters))
  const upper = page === 0 ? Infinity : (ends[page - 1] ?? Infinity)
  const lower = next ? ((activeData?.endAt ?? ends[page]) ?? -Infinity) : -Infinity
  const ownHere = ownLive.filter((j) => {
    const t = Date.parse(j.publishedAt)
    return t > lower && t <= upper
  })
  const entries = [
    ...items.map((job) => ({ kind: 'web', job, t: Date.parse(job.postedAt) })),
    ...ownHere.map((job) => ({ kind: 'own', job, t: Date.parse(job.publishedAt) })),
  ].sort((a, b) => b.t - a.t)
  const totalAll = total != null ? total + ownLive.length : null
  const anyMasked = ownItems.some((j) => j.company === MASK)

  const close = useCallback(() => {
    const p = new URLSearchParams(params)
    p.delete('job')
    setParams(p, { replace: true })
  }, [params, setParams])

  const detail = (
    <>
      {openId && (
        <FeedDetail id={openId} tab={tab} onClose={close} saved={saved.ids.has(openId)} saving={saving === openId} onToggleSave={toggleSave} applied={applied.has(openId)} onApply={startApply} signedIn={signedIn} onSignInFirst={(id) => goSignIn({ job: id })} />
      )}
      {applyId && signedIn && (
        <FeedApplyDialog key={applyId} id={applyId} onClose={closeApply} onApplied={(id) => setApplied((s) => new Set(s).add(id))} />
      )}
    </>
  )

  if (forMe) {
    const mine = own.items.filter((j) => !j.expired)
    return (
      <div ref={top} className="scroll-mt-32">
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{own.ready ? `${mine.length} ${mine.length === 1 ? 'match' : 'matches'} for you` : 'Matches for you'}</h2>
          <button type="button" onClick={() => update({ for: '' })} className={BTN_GHOST}>
            <Icon name="arrowLeft" className="h-4 w-4" /> All jobs
          </button>
        </div>
        <div className="mt-6">
          {!own.ready ? (
            <ul className="grid gap-4 md:grid-cols-2" aria-label="Loading matches">{[0, 1].map((i) => <CardSkeleton key={i} />)}</ul>
          ) : mine.length === 0 ? (
            <EmptyState
              icon="search"
              title="No matches yet"
              action={
                <div className="flex flex-wrap justify-center gap-3">
                  <Link to="/profile" className={BTN_GHOST}>Edit preferences</Link>
                  <button type="button" className={BTN_PRIMARY} onClick={() => update({ for: '' })}>Browse all jobs</button>
                </div>
              }
            >
              New opportunities arrive often. Widening the kinds of work you want helps too.
            </EmptyState>
          ) : (
            <ul className="stagger grid gap-4 md:grid-cols-2">{mine.map((job, i) => <JobCard key={job.ref} index={i} job={job} />)}</ul>
          )}
        </div>
      </div>
    )
  }

  if (showSaved) {
    return (
      <div ref={top} className="scroll-mt-32">
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Saved jobs</h2>
          <button type="button" onClick={() => showSavedView(false)} className={BTN_GHOST}>
            <Icon name="arrowLeft" className="h-4 w-4" /> All jobs
          </button>
        </div>
        {saveError && <Notice tone="error" className="mt-4">{saveError}</Notice>}
        <div className="mt-6">
          {!signedIn ? (
            <EmptyState icon="bookmark" title="Sign in to see your saved jobs" action={<button type="button" onClick={() => goSignIn({ saved: '1' })} className={BTN_PRIMARY}>Sign in</button>}>
              Your saved jobs are kept with your account.
            </EmptyState>
          ) : !saved.ready ? (
            <ul className="grid gap-4 md:grid-cols-2" aria-label="Loading saved jobs">{[0, 1].map((i) => <CardSkeleton key={i} />)}</ul>
          ) : saved.items.length === 0 ? (
            <EmptyState icon="bookmark" title="Nothing saved yet" action={<button type="button" onClick={() => showSavedView(false)} className={BTN_GHOST}>Browse jobs</button>}>
              Press Save on a job and it will be here.
            </EmptyState>
          ) : (
            <ul className="stagger grid gap-4 md:grid-cols-2">
              {saved.items.map((job, i) => <FeedCard key={job.id} index={i} job={job} onOpen={openJob} saved onToggleSave={toggleSave} saving={saving === job.id} applied={applied.has(job.id)} onApply={startApply} signedIn={signedIn} onSignInFirst={(id) => goSignIn({ job: id })} />)}
            </ul>
          )}
        </div>
        {detail}
      </div>
    )
  }

  return (
    <div ref={top} className="scroll-mt-32">
      <div role="tablist" aria-label="Job lists" className="mt-5 grid w-full grid-cols-2 rounded-full border border-fg/10 bg-fg/[0.03] p-1 sm:mt-6 sm:inline-flex sm:w-auto">
        {TABS.map(([t, name]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => tab !== t && switchTab(t)}
            className={`rounded-full px-3 sm:px-5 py-2 text-sm whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 ${
              tab === t ? 'bg-card font-medium text-fg shadow-sm ring-1 ring-fg/10' : 'text-fg/60 hover:text-fg'
            }`}
          >
            {name}
          </button>
        ))}
      </div>
      <div className={`${CARD} mt-3 sm:mt-4 p-1.5 sm:p-2.5`}>
        <label className="relative block">
          <span className="sr-only">Search jobs</span>
          <Icon name="search" className="pointer-events-none absolute left-3.5 sm:left-4 top-1/2 h-4 w-4 sm:h-5 sm:w-5 -translate-y-1/2 text-fg/40" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by role, skill or company"
            maxLength={80}
            className={`${INPUT} border-transparent bg-transparent py-2.5 sm:py-3 pl-10 sm:pl-12 text-sm sm:text-[15px] hover:border-transparent focus:ring-0 focus:border-transparent`}
          />
        </label>
      </div>

      {/* Compact mobile control bar: keeps Filters collapsed until tapped so job cards appear above the fold. */}
      <div className="mt-3 flex items-center gap-2 sm:hidden">
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          className={`${BTN_GHOST} py-2 !px-3.5 ${filtersOpen || active.length > 0 ? 'border-yzi-orange/50 bg-yzi-orange/[0.08] text-fg' : ''}`}
        >
          <Icon name="sliders" className="h-4 w-4" />
          Filters
          {active.length > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-yzi-orange px-1 text-[11px] font-semibold text-white">
              {active.length}
            </span>
          )}
        </button>
        <button type="button" onClick={() => showSavedView(true)} className={`${BTN_GHOST} py-2 !px-3.5`}>
          <Icon name="bookmark" className="h-4 w-4" /> Saved{saved.ready ? ` (${saved.items.length})` : ''}
        </button>
        {filtering && (
          <button type="button" onClick={clear} className="ml-auto text-xs font-medium text-fg/55 underline-offset-4 hover:text-fg hover:underline">
            Clear
          </button>
        )}
      </div>

      <div
        className={`${filtersOpen ? 'grid grid-cols-2' : 'hidden'} mt-3 gap-2 sm:mt-4 sm:flex sm:flex-wrap sm:items-center`}
        role="group"
        aria-label="Filters"
      >
        <select aria-label="Field" className={`${SMALL_SELECT} w-full sm:w-auto`} value={filters.category} onChange={(e) => update({ category: e.target.value })}>
          <option value="">Any field</option>
          {facets?.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <select aria-label="Kind of work" className={`${SMALL_SELECT} w-full sm:w-auto`} value={filters.type} onChange={(e) => update({ type: e.target.value })}>
          <option value="">Any kind of work</option>
          {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="Remote or on site" className={`${SMALL_SELECT} w-full sm:w-auto`} value={filters.workplace} onChange={(e) => update({ workplace: e.target.value })}>
          <option value="">Remote or on site</option>
          <option value="remote">Remote</option>
          <option value="onsite">On site</option>
        </select>
        <select aria-label="Country" className={`${SMALL_SELECT} w-full sm:w-auto`} value={filters.country} onChange={(e) => update({ country: e.target.value })}>
          <option value="">Any country</option>
          {facets?.countries.map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}
          {filters.country && !facets?.countries.some((c) => c.value === filters.country) && <option value={filters.country}>{filters.country}</option>}
        </select>
        <select aria-label="Posted" className={`${SMALL_SELECT} col-span-2 w-full sm:col-span-1 sm:w-auto`} value={filters.posted} onChange={(e) => update({ posted: e.target.value })}>
          <option value="">Any time</option>
          {POSTED.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {tab !== 'yzi' ? null : me?.profileReady ? (
          <Chip on={false} onClick={() => update({ for: 'me' })}>
            <Icon name="sparkles" className="h-3.5 w-3.5" /> Matches for me
          </Chip>
        ) : me ? (
          <Link to="/profile?next=%2Fwork%3Ffor%3Dme" className="col-span-2 inline-flex items-center gap-1.5 rounded-full border border-dashed border-fg/20 px-3.5 py-1.5 text-sm text-fg/65 hover:text-fg sm:col-span-1">
            <Icon name="sparkles" className="h-3.5 w-3.5" /> Complete your profile to see matches
          </Link>
        ) : null}
        <span className="hidden sm:inline-flex">
          <button type="button" onClick={() => showSavedView(true)} className={`${BTN_GHOST} py-2`}>
            <Icon name="bookmark" className="h-4 w-4" /> Saved{saved.ready ? ` (${saved.items.length})` : ''}
          </button>
        </span>
        {filtering && (
          <button type="button" onClick={clear} className="ml-1 hidden text-sm text-fg/55 underline-offset-4 hover:text-fg hover:underline sm:inline">
            Clear filters
          </button>
        )}
      </div>
      {active.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 motion-safe:animate-fade">
          {active.map((k) => (
            <Chip key={k} on onClick={() => update({ [k]: '' })}>
              {label[k]} <Icon name="x" className="h-3.5 w-3.5" />
            </Chip>
          ))}
        </div>
      )}

      {!me && anyMasked && state === 'ready' && (
        <div className={`${CARD} mt-4 flex items-center gap-3 px-3.5 py-2.5 sm:mt-8 sm:gap-4 sm:p-4 sm:px-5`}>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-fg/[0.06] text-fg/55 sm:h-10 sm:w-10 sm:rounded-xl"><Icon name="lock" className="h-4 w-4 sm:h-5 sm:w-5" /></span>
          <p className="min-w-0 flex-1 text-xs leading-snug text-fg/70 sm:text-sm sm:leading-normal">
            Some companies stay private until you sign in. <span className="hidden text-fg/50 sm:inline">It takes a minute, with Google or WhatsApp.</span>
          </p>
        </div>
      )}

      <div className="mt-5 sm:mt-8">
        {state === 'loading' && entries.length === 0 && (
          <ul className="grid gap-4 md:grid-cols-2" aria-label="Loading jobs">
            {[0, 1, 2, 3].map((i) => <CardSkeleton key={i} />)}
          </ul>
        )}
        {state === 'error' && (
          <Notice tone="error">
            {error}{' '}
            <button
              type="button"
              className="font-medium underline underline-offset-2"
              onClick={() => {
                feedCache.delete(cacheKey)
                setAttempt((a) => a + 1)
              }}
            >
              Try again
            </button>
          </Notice>
        )}
        {state === 'ready' && entries.length === 0 && ownClosed.length === 0 && (
          <EmptyState icon="search" title={filtering ? 'Nothing matches yet' : 'No jobs right now'} action={filtering ? <button type="button" onClick={clear} className={BTN_GHOST}>Clear filters</button> : null}>
            {filtering ? 'Try fewer words or another filter.' : 'We look for new jobs every hour. Please look again soon.'}
          </EmptyState>
        )}
        {(entries.length > 0 || (state === 'ready' && ownClosed.length > 0)) && state !== 'error' && (
          <div className={state === 'loading' ? 'opacity-60 transition' : 'transition'} aria-busy={state === 'loading'}>
            {totalAll != null && (
              <h2 className="mb-4 text-sm font-medium text-fg/60" aria-live="polite">
                {totalAll.toLocaleString('en-IN')} {totalAll === 1 ? 'job' : 'jobs'}{filtering ? ' match' : ''}
              </h2>
            )}
            <ul key={`${query}|${page}`} className="stagger grid gap-4 md:grid-cols-2">
              {entries.map((e, i) =>
                e.kind === 'own' ? (
                  <JobCard key={`own-${e.job.ref}`} index={i} job={e.job} />
                ) : (
                  <FeedCard key={e.job.id} index={i} tab={tab} job={e.job} onOpen={openJob} saved={saved.ids.has(e.job.id)} onToggleSave={toggleSave} saving={saving === e.job.id} applied={applied.has(e.job.id)} onApply={startApply} signedIn={signedIn} onSignInFirst={(id) => goSignIn({ job: id })} />
                ),
              )}
            </ul>
            {!next && ownClosed.length > 0 && (
              <section className="mt-14">
                <h2 className="mb-4 text-sm font-medium text-fg/50">Recently closed</h2>
                <ul className="grid gap-4 md:grid-cols-2">
                  {ownClosed.map((job) => <JobCard key={`closed-${job.ref}`} job={job} />)}
                </ul>
              </section>
            )}
            {(page > 0 || next) && (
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
            )}
          </div>
        )}
      </div>
      {saveError && <Notice tone="error" className="mt-4">{saveError}</Notice>}
      {detail}
    </div>
  )
}
