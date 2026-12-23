import { useCallback, useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, EmptyState, Field, INPUT, Notice, PageHeader, SELECT, Spinner } from '../components/marketplace/ui'
import { formatDate, formatPay } from '../components/marketplace/format'
import { addNote, listEngagements, listNotes, moveEngagement, movePayment, updateEngagement } from '../services/fulfilmentService'
import { errorMessage } from '../services/marketplaceApi'
import { engagementScreen, noteForm, reasonForm } from '../../netlify/lib/fields/forms.js'
import { formErrors } from '../../netlify/lib/fields/parseForm.js'
import { numberInput } from '../components/forms/useFieldForm'

const STATUS_LABEL = { assigned: 'Assigned', accepted: 'Accepted', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' }
const STATUS_TONE = { assigned: 'info', accepted: 'brand', in_progress: 'brand', completed: 'ok', cancelled: 'muted' }
const NEXT = { assigned: ['accepted', 'cancelled'], accepted: ['in_progress', 'cancelled'], in_progress: ['completed', 'cancelled'], completed: [], cancelled: [] }
const PAY_LABEL = { not_due: 'Not due', due: 'Due', paid: 'Paid', waived: 'Waived', disputed: 'Disputed' }
const PAY_TONE = { not_due: 'muted', due: 'warn', paid: 'ok', waived: 'muted', disputed: 'warn' }
const PAY_NEXT = { not_due: ['due', 'waived'], due: ['paid', 'disputed', 'waived'], disputed: ['paid', 'due', 'waived'], paid: ['disputed'], waived: [] }
const NEEDS_REASON = new Set(['cancelled', 'disputed'])
const UNITS = ['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift']

function Notes({ engagement }) {
  const [items, setItems] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    listNotes('engagement', engagement.id).then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [engagement.id])
  async function add(e) {
    e.preventDefault()
    // Spec 0020 (AC-9): a note holds no phone number, email or link.
    const problem = formErrors(noteForm, { body: text }).body
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    const r = await addNote('engagement', engagement.id, text)
    setBusy(false)
    if (!r.ok) return setError(errorMessage(r))
    setItems((all) => [{ ...r.data.note, author: 'You' }, ...(all ?? [])])
    setText('')
  }
  return (
    <div className="mt-4 border-t border-fg/10 pt-4">
      <p className="text-sm font-medium">Internal notes <span className="text-xs font-normal text-fg/45">Only admins see these. They cannot be edited or deleted.</span></p>
      <form onSubmit={add} className="mt-2 flex flex-wrap gap-2">
        <input aria-label="New note" className={`${INPUT} sm:max-w-md`} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="Write a note" />
        <button type="submit" className={BTN_GHOST} disabled={busy || !text.trim()}>Add note</button>
      </form>
      {error && <Notice tone="error" className="mt-2">{error}</Notice>}
      {items === null && !error && <Spinner />}
      <ul className="mt-3 space-y-2">
        {items?.map((n) => (
          <li key={n.id} className="rounded-xl bg-fg/[0.04] px-3 py-2 text-sm">
            <p className="whitespace-pre-line text-fg/85">{n.body}</p>
            <p className="mt-1 text-xs text-fg/45">{n.author} · {formatDate(n.createdAt)}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Card({ e, onChange }) {
  const [asking, setAsking] = useState(null) // { kind: 'status' | 'payment', to }
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState(false)
  const [form, setForm] = useState({ pay: e.agreedPayPaise != null ? String(e.agreedPayPaise / 100) : '', unit: e.agreedPayUnit ?? 'month', start: e.startDate ?? '', end: e.endDate ?? '' })
  const [initialForm] = useState(form)
  const [notes, setNotes] = useState(false)

  async function run(call) {
    setBusy(true)
    setError('')
    const r = await call
    setBusy(false)
    if (!r.ok) return setError(r.status === 409 ? 'Someone else changed this. Reload.' : errorMessage(r))
    setAsking(null)
    setReason('')
    setEdit(false)
    onChange(r.data.engagement)
  }
  const go = (kind, to) => (NEEDS_REASON.has(to) ? setAsking({ kind, to }) : run((kind === 'status' ? moveEngagement : movePayment)(e.id, { version: e.version, to })))
  const confirm = () => {
    const problem = formErrors(reasonForm(2000), { reason }).reason // spec 0020 (AC-9)
    if (problem) return setError(problem)
    return confirmMove()
  }
  const confirmMove = () => run((asking.kind === 'status' ? moveEngagement : movePayment)(e.id, { version: e.version, to: asking.to, reason: reason.trim() }))
  const save = (ev) => {
    ev.preventDefault()
    // Spec 0020 (AC-10, AC-11): whole rupees, real dates in range, end not before start; old stored values pass (AC-12).
    const problems = formErrors(engagementScreen, form, { before: initialForm })
    const problem = problems.pay ?? problems.start ?? problems.end
    if (problem) return setError(problem)
    const paise = form.pay === '' ? null : Number(String(form.pay).replace(/,/g, '')) * 100
    run(updateEngagement(e.id, { version: e.version, data: { agreedPayPaise: paise, agreedPayUnit: paise === null ? null : form.unit, startDate: form.start || null, endDate: form.end || null } }))
  }

  return (
    <li className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{e.candidate?.name || 'Unnamed'} <span className="font-normal text-fg/50">for</span> {e.job?.title}</p>
          <p className="text-xs text-fg/55">{e.job?.company} · Job #{e.job?.ref} · {formatPay({ minPaise: e.agreedPayPaise, unit: e.agreedPayUnit }) || 'Pay not set'}{e.startDate ? ` · from ${formatDate(e.startDate)}` : ''}{e.endDate ? ` to ${formatDate(e.endDate)}` : ''}</p>
        </div>
        <div className="flex gap-2"><Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge><Badge tone={PAY_TONE[e.paymentStatus]}>Payment: {PAY_LABEL[e.paymentStatus]}</Badge></div>
      </div>
      {e.statusReason && <p className="mt-2 text-xs text-fg/50">Reason: {e.statusReason}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-xs font-medium text-fg/55">Work</p>
          <div className="flex flex-wrap gap-2">
            {NEXT[e.status].map((to) => <button key={to} type="button" disabled={busy} className={to === 'cancelled' ? BTN_GHOST : BTN_PRIMARY} onClick={() => go('status', to)}>{to === 'cancelled' ? 'Cancel' : `Mark ${STATUS_LABEL[to].toLowerCase()}`}</button>)}
            {NEXT[e.status].length === 0 && <span className="text-xs text-fg/45">Final</span>}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-fg/55">Payment (tracked by hand, nothing is sent)</p>
          <div className="flex flex-wrap gap-2">
            {PAY_NEXT[e.paymentStatus].map((to) => <button key={to} type="button" disabled={busy} className={BTN_GHOST} onClick={() => go('payment', to)}>Mark {PAY_LABEL[to].toLowerCase()}</button>)}
            {PAY_NEXT[e.paymentStatus].length === 0 && <span className="text-xs text-fg/45">Final</span>}
          </div>
        </div>
      </div>

      {asking && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${INPUT} sm:max-w-sm`} aria-label="Reason" placeholder="Reason (needed)" value={reason} maxLength={500} onChange={(ev) => setReason(ev.target.value)} autoFocus />
          <button type="button" className={BTN_PRIMARY} disabled={busy || reason.trim().length < 2} onClick={confirm}>Confirm</button>
          <button type="button" className={BTN_GHOST} onClick={() => setAsking(null)}>Cancel</button>
        </div>
      )}
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}

      <div className="mt-4 flex flex-wrap gap-2">
        {!['completed', 'cancelled'].includes(e.status) && <button type="button" className={BTN_GHOST} onClick={() => setEdit((v) => !v)}>{edit ? 'Close' : 'Edit pay and dates'}</button>}
        <button type="button" className={BTN_GHOST} onClick={() => setNotes((v) => !v)}>{notes ? 'Hide notes' : 'Notes'}</button>
      </div>
      {edit && (
        <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-4">
          <Field label="Agreed pay (₹)" htmlFor={`p-${e.id}`}><input id={`p-${e.id}`} className={INPUT} inputMode="numeric" value={form.pay} onChange={(ev) => setForm((f) => ({ ...f, pay: numberInput(ev.target.value) }))} /></Field>
          <Field label="Per" htmlFor={`u-${e.id}`}><select id={`u-${e.id}`} className={SELECT} value={form.unit} onChange={(ev) => setForm((f) => ({ ...f, unit: ev.target.value }))}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></Field>
          <Field label="Start" htmlFor={`s-${e.id}`}><input id={`s-${e.id}`} type="date" className={INPUT} value={form.start} onChange={(ev) => setForm((f) => ({ ...f, start: ev.target.value }))} /></Field>
          <Field label="End" htmlFor={`e-${e.id}`}><input id={`e-${e.id}`} type="date" className={INPUT} value={form.end} onChange={(ev) => setForm((f) => ({ ...f, end: ev.target.value }))} /></Field>
          <div className="sm:col-span-4"><button type="submit" className={BTN_PRIMARY} disabled={busy}>Save</button></div>
        </form>
      )}
      {notes && <Notes engagement={e} />}
    </li>
  )
}

function List() {
  const [status, setStatus] = useState('')
  const [payment, setPayment] = useState('')
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    listEngagements({ status, payment }).then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [status, payment])
  useEffect(() => {
    load()
  }, [load])
  return (
    <>
      <PageHeader title="Placements" subtitle="People placed with a business, and whether the work and the payment are done. Start one from an applicant marked Selected." />
      <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Work status">
        <Chip on={status === ''} onClick={() => { setItems(null); setStatus('') }}>All</Chip>
        {Object.entries(STATUS_LABEL).map(([k, l]) => <Chip key={k} on={status === k} onClick={() => { setItems(null); setStatus(k) }}>{l}</Chip>)}
        <select aria-label="Payment" className={`${SELECT} ml-auto w-44!`} value={payment} onChange={(e) => { setItems(null); setPayment(e.target.value) }}>
          <option value="">Any payment</option>
          {Object.entries(PAY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <div className="mt-6"><EmptyState icon="briefcase" title="No placements">Mark an applicant as Selected, then start a placement from the applicant.</EmptyState></div>}
      {items?.length > 0 && <ul className="mt-6 space-y-4">{items.map((e) => <Card key={e.id} e={e} onChange={(n) => setItems((all) => all.map((x) => (x.id === n.id ? n : x)))} />)}</ul>}
    </>
  )
}

export default function HrEngagements() {
  useEffect(() => {
    document.title = 'Placements · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate admin>{() => (<><HrTabs /><List /></>)}</HrGate>
    </MpShell>
  )
}
