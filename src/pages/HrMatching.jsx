import { useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, EmptyState, INPUT, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { formatDate } from '../components/marketplace/format'
import { adminMoveApplication } from '../services/hrJobsService'
import { getMatches, listIntroductions, listPeople, shortlistPerson } from '../services/fulfilmentService'
import { errorMessage } from '../services/marketplaceApi'
import { AVAILABILITY_LABELS, AVAILABILITY_OPTIONS } from '../../netlify/lib/marketplace/availability.js'

const ORIGIN = { admin_suggested: 'Suggested by us', employer_requested: 'Asked for by the business' }
const NEXT = { shortlisted: [['submitted_to_employer', 'Send to business'], ['rejected', 'Drop']], submitted_to_employer: [['interviewing', 'Interviewing'], ['selected', 'Selected'], ['rejected', 'Drop']] }

function Introductions() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    listIntroductions().then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [])
  async function move(i, to) {
    if (to === 'interviewing') return setError('Set interview times from the applicant list once the person has applied. For now use Selected or Drop.')
    setBusy(i.applicationId)
    setError('')
    const reason = to === 'rejected' ? window.prompt('A short reason (optional):') ?? undefined : undefined
    const r = await adminMoveApplication(i.applicationId, { version: i.version, to, reason })
    setBusy('')
    if (!r.ok) return setError(r.status === 409 ? 'Changed elsewhere. Reload.' : errorMessage(r))
    setItems((all) => all.map((x) => (x.applicationId === i.applicationId ? { ...x, status: r.data.application.status, version: r.data.application.version } : x)))
  }
  return (
    <>
      {error && <Notice tone="error" className="mb-4">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <EmptyState icon="users" title="No introductions yet">People you shortlist, and people a business asks for, appear here.</EmptyState>}
      {items?.length > 0 && (
        <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
          {items.map((i) => (
            <li key={i.applicationId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.name} <span className="font-normal text-fg/50">for</span> {i.job.title}</p>
                <p className="text-xs text-fg/55">{i.job.company} · Job #{i.job.ref} · {ORIGIN[i.origin]} · {formatDate(i.createdAt)}{i.matchReason ? ` · ${i.matchReason}` : ''}</p>
              </div>
              <Badge tone="info">{i.status.replaceAll('_', ' ')}</Badge>
              <div className="flex gap-2">
                {(NEXT[i.status] ?? []).filter(([to]) => to !== 'interviewing').map(([to, label]) => <button key={to} type="button" className={BTN_GHOST} disabled={busy === i.applicationId} onClick={() => move(i, to)}>{label}</button>)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function Matches() {
  const [ref, setRef] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState({})
  const [busy, setBusy] = useState(false)
  async function find(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setData(null)
    const r = await getMatches(ref.replace(/\D/g, ''))
    setBusy(false)
    if (!r.ok) return setError(r.status === 404 ? 'No job with that number.' : errorMessage(r))
    setData(r.data)
  }
  async function shortlist(p) {
    const r = await shortlistPerson(data.job.ref, { candidateProfileId: p.profileId, matchReason: p.reasons.slice(0, 3).join(', ').slice(0, 300) })
    if (!r.ok) return setError(r.status === 409 ? 'Already shortlisted or applied.' : errorMessage(r))
    setDone((d) => ({ ...d, [p.profileId]: true }))
  }
  return (
    <>
      <form onSubmit={find} className="flex flex-wrap items-center gap-2">
        <input className={`${INPUT} w-48!`} aria-label="Job number" inputMode="numeric" placeholder="Job number, e.g. 1001" value={ref} onChange={(e) => setRef(e.target.value)} />
        <button type="submit" className={BTN_PRIMARY} disabled={busy || !ref.trim()}>{busy ? 'Looking…' : 'Find people'}</button>
      </form>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {data && (
        <div className="mt-6">
          <p className="mb-3 text-sm text-fg/65">Best fits for <strong>{data.job.title}</strong> ({data.job.company}). Ranked by rules, with the reasons shown. {data.considered} people fit.</p>
          {data.items.length === 0 ? (
            <EmptyState icon="users" title="No one fits yet">People need a profile, consent, and to not be marked unavailable.</EmptyState>
          ) : (
            <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
              {data.items.map((p) => (
                <li key={p.profileId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-fg/[0.06] text-sm font-semibold tabular-nums">{p.score}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.name} <span className="text-xs font-normal text-fg/50">{p.city ?? 'Remote'} · {AVAILABILITY_LABELS[p.availability]}</span></p>
                    <p className="text-xs text-fg/60">{p.reasons.join(' · ')}</p>
                  </div>
                  {done[p.profileId] ? <Badge tone="ok" icon="checkCircle">Shortlisted</Badge> : <button type="button" className={BTN_GHOST} onClick={() => shortlist(p)}>Shortlist</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  )
}

function People() {
  const [availability, setAvailability] = useState('')
  const [stale, setStale] = useState(false)
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listPeople({ availability, stale }).then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [availability, stale])
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <Chip on={availability === ''} onClick={() => { setItems(null); setAvailability('') }}>Everyone</Chip>
        {AVAILABILITY_OPTIONS.map(([v, l]) => <Chip key={v} on={availability === v} onClick={() => { setItems(null); setAvailability(v) }}>{l}</Chip>)}
        <Chip on={stale} onClick={() => { setItems(null); setStale((s) => !s) }}>Not confirmed in 30 days</Chip>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <EmptyState icon="users" title="No one matches this filter" />}
      {items?.length > 0 && (
        <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
          {items.map((p) => (
            <li key={p.profileId} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.name}</p>
                <p className="text-xs text-fg/55">{p.city ?? 'No city'} · {AVAILABILITY_LABELS[p.availability]}{p.availability === 'available_from' && p.availableFrom ? ` ${formatDate(p.availableFrom)}` : ''} · updated {formatDate(p.availabilityUpdatedAt)}</p>
              </div>
              {p.stale && <Badge tone="warn">Not confirmed lately</Badge>}
              {p.assessmentScore != null && <Badge tone="ok">Score {p.assessmentScore}</Badge>}
              {p.shared && <Badge tone="info">Shares with businesses</Badge>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function Page() {
  const [tab, setTab] = useState('intros')
  return (
    <>
      <PageHeader title="Matching" subtitle="Find the best people for a job, shortlist them, and follow introductions. Only people who gave consent appear." />
      <div className="mt-6 mb-6 flex flex-wrap gap-2" role="group" aria-label="Section">
        <Chip on={tab === 'intros'} onClick={() => setTab('intros')}>Introductions</Chip>
        <Chip on={tab === 'match'} onClick={() => setTab('match')}>Find people for a job</Chip>
        <Chip on={tab === 'people' } onClick={() => setTab('people')}>All people</Chip>
      </div>
      {tab === 'intros' && <Introductions />}
      {tab === 'match' && <Matches />}
      {tab === 'people' && <People />}
    </>
  )
}

export default function HrMatching() {
  useEffect(() => {
    document.title = 'Matching · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate admin>{() => (<><HrTabs /><Page /></>)}</HrGate>
    </MpShell>
  )
}
