import { useCallback, useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, EmptyState, INPUT, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { formatDate } from '../components/marketplace/format'
import { decideEmployer, listEmployerRequests } from '../services/businessService'
import { errorMessage } from '../services/marketplaceApi'

const VIEWS = [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['suspended', 'Paused']]
const TONE = { pending: 'warn', approved: 'ok', rejected: 'muted', suspended: 'muted' }

function Row({ e, onDone }) {
  const [reason, setReason] = useState('')
  const [asking, setAsking] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function decide(to, why) {
    setBusy(true)
    setError('')
    const r = await decideEmployer(e.id, { version: e.version, to, reason: why || undefined })
    setBusy(false)
    if (!r.ok) return setError(r.status === 409 ? 'Someone else changed this. Reload.' : errorMessage(r))
    onDone()
  }
  const moves = { pending: [['approved', 'Approve', true], ['rejected', 'Reject', false, true]], approved: [['suspended', 'Pause', false, true]], suspended: [['approved', 'Approve again', true]], rejected: [['approved', 'Approve', true]] }[e.approvalStatus] ?? []
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{e.name}</p>
          <p className="truncate text-xs text-fg/55">
            {e.owner ? `${e.owner.name || 'Unnamed'} · ${e.owner.email}` : 'Added by the team'}
            {e.contactPhone ? ` · ${e.contactPhone}` : ''}
            {e.website ? ` · ${e.website}` : ''} · {formatDate(e.createdAt)}
          </p>
          {e.approvalReason && <p className="mt-1 text-xs text-fg/50">Reason: {e.approvalReason}</p>}
        </div>
        <Badge tone={TONE[e.approvalStatus]}>{VIEWS.find(([k]) => k === e.approvalStatus)?.[1] ?? e.approvalStatus}</Badge>
      </div>
      {asking ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${INPUT} sm:max-w-sm`} aria-label="Reason" placeholder="Reason (needed)" value={reason} maxLength={500} onChange={(ev) => setReason(ev.target.value)} autoFocus />
          <button type="button" className={BTN_PRIMARY} disabled={busy || reason.trim().length < 2} onClick={() => decide(asking[0], reason.trim())}>{asking[1]}</button>
          <button type="button" className={BTN_GHOST} onClick={() => setAsking(null)}>Cancel</button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {moves.map((m) => (
            <button key={m[0]} type="button" disabled={busy} className={m[2] ? BTN_PRIMARY : BTN_GHOST} onClick={() => (m[3] ? setAsking(m) : decide(m[0]))}>{m[1]}</button>
          ))}
        </div>
      )}
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
    </li>
  )
}

function Queue() {
  const [view, setView] = useState('pending')
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    listEmployerRequests({ status: view }).then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [view])
  useEffect(() => {
    load()
  }, [load])
  return (
    <>
      <PageHeader title="Businesses" subtitle="Businesses that signed up themselves. Approving one lets it send requirements and take the business check." />
      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Show">
        {VIEWS.map(([k, label]) => <Chip key={k} on={view === k} onClick={() => { setItems(null); setView(k) }}>{label}</Chip>)}
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <div className="mt-6"><EmptyState icon="building" title="Nothing here">No businesses in this list.</EmptyState></div>}
      {items?.length > 0 && <ul className={`${CARD} mt-6 divide-y divide-fg/[0.07]`}>{items.map((e) => <Row key={e.id} e={e} onDone={load} />)}</ul>}
    </>
  )
}

export default function HrEmployers() {
  useEffect(() => {
    document.title = 'Businesses · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate admin>{() => (<><HrTabs /><Queue /></>)}</HrGate>
    </MpShell>
  )
}
