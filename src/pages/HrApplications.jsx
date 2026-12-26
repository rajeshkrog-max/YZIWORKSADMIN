import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, CARD, Badge, Chip, EmptyState, INPUT, Notice, PageHeader, SELECT, Spinner } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import ApplicantCard from '../components/marketplace/ApplicantCard'
import { formatDate } from '../components/marketplace/format'
import { getApplication, listAllApplications } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { HR_STATUS_LABELS } from '../../netlify/lib/marketplace/matchRules.js'

const STATUS_TONE = { applied: 'neutral', shortlisted: 'info', interviewing: 'brand', selected: 'ok', rejected: 'muted', withdrawn: 'muted' }
const SMALL = 'w-auto py-2 text-sm'

/** One row; opening it loads the contact details and profile (logged as a view, spec 0009 AC-12). */
function Row({ item, onStatus }) {
  const [open, setOpen] = useState(false)
  const [card, setCard] = useState(null)
  const [error, setError] = useState('')
  async function toggle() {
    if (open) return setOpen(false)
    setOpen(true)
    if (card) return
    setError('')
    const r = await getApplication(item.applicationId)
    if (!r.ok) return setError(errorMessage(r))
    setCard(r.data.application)
  }
  return (
    <li>
      <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 text-left text-sm transition hover:bg-fg/[0.025]">
        <Icon name="chevronRight" className={`h-4 w-4 text-fg/40 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="min-w-0 flex-1 font-medium">{item.name}</span>
        <span className="text-fg/60">{item.job.title} <span className="text-fg/40">#{item.job.ref}</span></span>
        <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>{HR_STATUS_LABELS[item.status] ?? item.status}</Badge>
        <span className="w-24 text-right text-xs text-fg/45">{formatDate(item.appliedAt)}</span>
      </button>
      {open && (
        <div className="border-t border-fg/[0.06] bg-fg/[0.015]">
          {error && <Notice tone="error" className="m-4">{error}</Notice>}
          {!card && !error && <Spinner label="Opening" />}
          {card && (
            <ul>
              <ApplicantCard
                applicant={card}
                onChange={(changed) => {
                  setCard(changed)
                  onStatus(item.applicationId, changed.status)
                }}
              />
            </ul>
          )}
          {card && (
            <div className="px-5 pb-4">
              <Link to={`/recruitment/jobs/${card.job.ref}`} className="text-sm text-accent-orange-fg hover:underline underline-offset-4">Open the job</Link>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

function Applications() {
  const [params, setParams] = useSearchParams()
  const query = params.toString()
  const [items, setItems] = useState(null)
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  // Typed filters keep their own state and reach the URL after a short pause. A box bound straight to the
  // URL loses keystrokes, because the router applies each URL change a moment later.
  const [q, setQ] = useState(params.get('q') ?? '')
  const [jobRef, setJobRef] = useState(params.get('ref') ?? '')

  const update = (k, v) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }
  useEffect(() => {
    const term = q.trim()
    if ((params.get('q') ?? '') === term || (term && term.length < 2)) return
    const id = setTimeout(() => {
      const p = new URLSearchParams(params)
      if (term) p.set('q', term)
      else p.delete('q')
      setParams(p, { replace: true })
    }, 350)
    return () => clearTimeout(id)
  }, [q, params, setParams])
  useEffect(() => {
    if ((params.get('ref') ?? '') === jobRef) return
    const id = setTimeout(() => {
      const p = new URLSearchParams(params)
      if (jobRef) p.set('ref', jobRef)
      else p.delete('ref')
      setParams(p, { replace: true })
    }, 350)
    return () => clearTimeout(id)
  }, [jobRef, params, setParams])
  useEffect(() => {
    let alive = true
    listAllApplications(query).then((r) => {
      if (!alive) return
      if (!r.ok) return setError(errorMessage(r))
      setError('')
      setItems(r.data.items)
      setNext(r.data.nextCursor)
    })
    return () => {
      alive = false
    }
  }, [query])
  // The collapsed row shows the new status at once.
  const setStatus = (id, status) => setItems((all) => all.map((x) => (x.applicationId === id ? { ...x, status } : x)))
  async function more() {
    const p = new URLSearchParams(params)
    p.set('cursor', next)
    const r = await listAllApplications(p.toString())
    if (!r.ok) return setError(errorMessage(r))
    setItems((all) => [...all, ...r.data.items])
    setNext(r.data.nextCursor)
  }

  return (
    <>
      <PageHeader title="Applications" subtitle="Every application, across all jobs. Open a row to see contact details and the profile (each opening is recorded)." />
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <label className="relative">
          <span className="sr-only">Search by name or email</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/40" />
          <input type="search" className={`${INPUT} w-64 py-2 pl-9`} placeholder="Name or email" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select aria-label="Status" className={`${SELECT.replace('w-full', '')} ${SMALL} pr-9`} value={params.get('status') ?? ''} onChange={(e) => update('status', e.target.value)}>
          <option value="">Any status</option>
          {['applied', 'shortlisted', 'interviewing', 'selected', 'rejected', 'withdrawn'].map((st) => <option key={st} value={st}>{HR_STATUS_LABELS[st]}</option>)}
        </select>
        <input aria-label="Job number" inputMode="numeric" className={`${INPUT.replace('w-full', '')} w-28 py-2 text-sm`} placeholder="Job #" value={jobRef} onChange={(e) => setJobRef(e.target.value.replace(/\D/g, '').slice(0, 9))} />
        <input aria-label="Applied from" type="date" className={`${INPUT.replace('w-full', '')} ${SMALL}`} value={params.get('from') ?? ''} onChange={(e) => update('from', e.target.value)} />
        <input aria-label="Applied to" type="date" className={`${INPUT.replace('w-full', '')} ${SMALL}`} value={params.get('to') ?? ''} onChange={(e) => update('to', e.target.value)} />
        <Chip on={params.get('stale') === '1'} onClick={() => update('stale', params.get('stale') === '1' ? '' : '1')}>Waiting 3+ days</Chip>
        {query && (
          <button type="button" className="text-sm text-fg/55 hover:text-fg hover:underline underline-offset-4" onClick={() => { setQ(''); setJobRef(''); setParams('', { replace: true }) }}>
            Clear
          </button>
        )}
      </div>
      <div className="mt-6">
        {error && <Notice tone="error">{error}</Notice>}
        {!items && !error && <Spinner label="Loading applications" />}
        {items && items.length === 0 && <EmptyState icon="users" title={query ? 'No applications match' : 'No applications yet'}>{query ? 'Try another filter.' : 'Applications show here as candidates apply.'}</EmptyState>}
        {items && items.length > 0 && <ul className={`${CARD} divide-y divide-fg/[0.07] overflow-hidden`}>{items.map((i) => <Row key={i.applicationId} item={i} onStatus={setStatus} />)}</ul>}
        {next && (
          <div className="mt-4 text-center">
            <button type="button" className={BTN_GHOST} onClick={more}>Show more</button>
          </div>
        )}
      </div>
    </>
  )
}

export default function HrApplications() {
  useEffect(() => {
    document.title = 'Applications · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <Applications />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
