import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, CompanyAvatar, EmptyState, INPUT, Notice, PageHeader, Skeleton, Switch } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { getAttention, listHrJobs, updateHrJob } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { switchError } from '../components/marketplace/hrErrors'

/** Quick views over the three switches (the server filters). */
const VIEWS = [
  ['all', 'All requirements', {}],
  ['board', 'On the board', { visible: true, active: true }],
  ['hidden', 'Hidden', { visible: false }],
  ['inactive', 'Inactive', { active: false }],
  ['masked', 'Masked', { masked: true }],
  ['drafts', 'Drafts', { status: 'draft' }],
  ['from_businesses', 'From businesses', { status: 'submitted' }],
]
// Views opened from Needs attention (spec 0009 AC-13); not shown as chips.
const HIDDEN_VIEWS = [
  ['stale_drafts', 'Old drafts', { status: 'draft', staleDrafts: true }],
  ['past_apply_by', 'Open past apply by', { status: 'open', pastApplyBy: true }],
]
const ALL_VIEWS = [...VIEWS, ...HIDDEN_VIEWS]
const SWITCHES = [
  ['active', 'Active', 'Off shows it greyed out as expired'],
  ['visible', 'Visible', 'Off hides it from everyone but the recruitment team'],
  ['masked', 'Masked', 'On hides the company from visitors who are not signed in'],
]

/** Where the job stands for candidates, in one word. */
function StatusBadge({ job }) {
  if (job.status === 'submitted') return <Badge tone="warn" icon="building">From a business</Badge>
  if (job.status === 'rejected') return <Badge tone="muted">Rejected</Badge>
  if (job.status === 'draft') return <Badge tone="info" icon="file">Draft</Badge>
  if (job.status === 'closed') return <Badge tone="muted">Closed</Badge>
  if (!job.visible) return <Badge tone="muted" icon="eyeOff">Hidden</Badge>
  if (job.expired) return <Badge tone="warn" icon="clock">Expired</Badge>
  return <Badge tone="ok" icon="checkCircle">Live</Badge>
}

function RowSkeleton() {
  return (
    <tr className="border-b border-fg/[0.06]">
      <td className="px-5 py-4"><div className="flex items-center gap-3"><Skeleton className="h-9 w-9 rounded-lg" /><div className="space-y-2"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-28" /></div></div></td>
      {[0, 1, 2, 3, 4].map((i) => <td key={i} className="px-4 py-4"><Skeleton className="h-5 w-12" /></td>)}
    </tr>
  )
}

function JobsTable({ initialView = 'all' }) {
  const [q, setQ] = useState('')
  const [view, setView] = useState(ALL_VIEWS.some(([k]) => k === initialView) ? initialView : 'all')
  const [items, setItems] = useState([])
  const [next, setNext] = useState(null)
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')
  const [busyRef, setBusyRef] = useState(null)
  const load = useCallback(
    async (cursor) => {
      const filters = ALL_VIEWS.find(([k]) => k === view)[2]
      const r = await listHrJobs({ q, cursor, ...filters })
      if (!r.ok) {
        setError(errorMessage(r))
        setState('error')
        return
      }
      setItems((prev) => (cursor ? [...prev, ...r.data.items] : r.data.items))
      setNext(r.data.nextCursor)
      setState('ready')
    },
    [q, view],
  )

  useEffect(() => {
    const id = setTimeout(() => load(), 250)
    return () => clearTimeout(id)
  }, [load])

  async function flip(job, flag) {
    setError('')
    setBusyRef(job.ref)
    const r = await updateHrJob(job.ref, { version: job.version, [flag]: !job[flag] })
    setBusyRef(null)
    if (!r.ok) return setError(`#${job.ref}: ${switchError(r)}`)
    setItems((prev) => prev.map((j) => (j.ref === job.ref ? { ...r.data.job, applicantCount: j.applicantCount } : j)))
  }

  const searching = Boolean(q.trim()) || view !== 'all'

  return (
    <>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {[...VIEWS, ...HIDDEN_VIEWS.filter(([k]) => k === view)].map(([k, label]) => (
            <Chip key={k} on={view === k} onClick={() => setView(k)}>{label}</Chip>
          ))}
        </div>
        <label className="relative block lg:w-80">
          <span className="sr-only">Search requirements</span>
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/40" />
          <input type="search" className={`${INPUT} pl-10`} placeholder="Search title or company" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {state === 'error' && items.length === 0 ? null : state === 'ready' && items.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={searching ? 'search' : 'briefcase'}
            title={searching ? 'No requirements match' : 'No requirements yet'}
            action={
              searching ? (
                <button type="button" className={BTN_GHOST} onClick={() => { setQ(''); setView('all') }}>Show all requirements</button>
              ) : (
                <Link to="/recruitment/import" className={BTN_PRIMARY}><Icon name="upload" /> Import a file</Link>
              )
            }
          >
            {searching ? 'Try another word or view.' : 'Import a CSV or Excel file, or add a requirement by hand.'}
          </EmptyState>
        </div>
      ) : (
        <div className={`${CARD} mt-6 overflow-x-auto`}>
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-fg/45">
              <tr className="border-b border-fg/10">
                <th scope="col" className="px-5 py-3 font-medium">Requirement</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Applied</th>
                {SWITCHES.map(([k, label, hint]) => (
                  <th key={k} scope="col" className="px-4 py-3 font-medium" title={hint}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state === 'loading' && [0, 1, 2].map((i) => <RowSkeleton key={i} />)}
              {state !== 'loading' &&
                items.map((job) => (
                  <tr key={job.ref} className="border-b border-fg/[0.06] transition last:border-0 hover:bg-fg/[0.025]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <CompanyAvatar name={job.companyName} size="sm" />
                        <div className="min-w-0">
                          <Link to={`/recruitment/jobs/${job.ref}`} className="font-medium text-fg hover:text-accent-orange-fg focus-visible:outline-none focus-visible:underline">
                            {job.title}
                          </Link>
                          <div className="mt-0.5 truncate text-xs text-fg/50">
                            <span className="tabular-nums">#{job.ref}</span> · {job.companyName}{job.city?.label ? ` · ${job.city.label}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge job={job} />
                        {job.visible && job.workMode !== 'remote' && !job.pinCode && <Badge tone="warn">PIN needed</Badge>}
                        {/* Paused or Filled next to the visibility badge; Draft and Closed already say it in the badge. */}
                        {!['open', 'draft', 'closed', 'submitted', 'rejected'].includes(job.status) && <span className="text-xs capitalize text-fg/45">{job.status}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center gap-1.5 tabular-nums ${job.applicantCount ? 'text-fg' : 'text-fg/40'}`}>
                        <Icon name="users" className="h-4 w-4 text-fg/40" /> {job.applicantCount}
                      </span>
                    </td>
                    {SWITCHES.map(([flag]) => (
                      <td key={flag} className="px-4 py-3.5">
                        <Switch checked={Boolean(job[flag])} label={`${flag} for job ${job.ref}`} disabled={busyRef === job.ref} onChange={() => flip(job, flag)} />
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {next && (
        <div className="mt-6 text-center">
          <button type="button" className={BTN_GHOST} onClick={() => load(next)}>Load more</button>
        </div>
      )}
    </>
  )
}

/** Needs attention (spec 0009 AC-13): three counts, each opening its list. */
function Attention() {
  const [counts, setCounts] = useState(null)
  useEffect(() => {
    getAttention().then((r) => r.ok && setCounts(r.data))
  }, [])
  if (!counts || counts.staleApplied + counts.oldDrafts + counts.pastApplyBy + (counts.fromBusinesses ?? 0) === 0) return null
  const items = [
    [counts.fromBusinesses, 'Requirements from businesses', '/recruitment/jobs?view=from_businesses', 'file'],
    [counts.staleApplied, 'Applications waiting 3+ days', '/recruitment/applications?stale=1', 'users'],
    [counts.oldDrafts, 'Drafts untouched for 7+ days', '/recruitment/jobs?status=draft&staleDrafts=1', 'file'],
    [counts.pastApplyBy, 'Open requirements past their apply-by date', '/recruitment/jobs?status=open&pastApplyBy=1', 'clock'],
  ].filter(([n]) => n > 0)
  return (
    <section className="mb-8">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-fg/60"><Icon name="alert" className="h-4 w-4 text-amber-400 light:text-amber-600" /> Needs attention</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(([n, label, to, icon]) => (
          <Link key={to} to={to} className={`${CARD} flex items-center gap-4 p-4 transition hover:border-amber-500/40`}>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-400 light:text-amber-600"><Icon name={icon} className="h-5 w-5" /></span>
            <span>
              <span className="block text-2xl font-bold leading-none tabular-nums">{n}</span>
              <span className="mt-1 block text-xs text-fg/55">{label}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

/** The quick view a URL asks for: `?view=…`, or the filter form spec 0009 AC-13 links to. */
function viewFromParams(params) {
  if (params.get('view')) return params.get('view')
  if (params.get('staleDrafts') === '1') return 'stale_drafts'
  if (params.get('pastApplyBy') === '1') return 'past_apply_by'
  if (params.get('status') === 'draft') return 'drafts'
  return 'all'
}

export default function HrJobs() {
  const [params] = useSearchParams()
  const view = viewFromParams(params)
  useEffect(() => {
    document.title = 'Requirements · Recruitment · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <PageHeader
              title="Requirements"
              subtitle="New requirements start hidden. Switch Visible on when a requirement is ready for candidates."
              actions={
                <>
                  <Link to="/recruitment/import" className={BTN_GHOST}><Icon name="upload" /> Import file</Link>
                  <Link to="/recruitment/jobs/new" className={BTN_PRIMARY}><Icon name="plus" /> Add a requirement</Link>
                </>
              }
            />
            <div className="mt-8">
              <Attention />
              <JobsTable key={view} initialView={view} />
            </div>
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
