import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import AssessmentCard from '../components/marketplace/AssessmentCard'
import EngagementsCard from '../components/marketplace/EngagementsCard'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, EmptyState, Field, INPUT, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { formatDate } from '../components/marketplace/format'
import { useMe } from '../components/marketplace/useMe'
import { getMyBusiness, listMyRequirements, saveMyBusiness, signUpBusiness } from '../services/businessService'
import { getMe } from '../services/marketplaceAuthService'
import { errorMessage } from '../services/marketplaceApi'

const STATUS = {
  submitted: ['warn', 'With our team'],
  draft: ['info', 'Accepted, being prepared'],
  open: ['ok', 'On the job board'],
  paused: ['warn', 'Paused'],
  filled: ['brand', 'Filled'],
  closed: ['muted', 'Closed'],
  rejected: ['muted', 'Not taken'],
}

function SignUpForm({ onDone }) {
  const [form, setForm] = useState({ name: '', contactName: '', contactPhone: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  async function submit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    const r = await signUpBusiness(form)
    setBusy(false)
    if (!r.ok) {
      if (r.data?.error === 'invalid') return setError(r.data.field === 'name' ? 'Please enter your business name.' : 'Please check the details and try again.')
      return setError(errorMessage(r))
    }
    onDone(r.data.business)
  }
  return (
    <form onSubmit={submit} className={`${CARD} mt-8 max-w-xl space-y-5 p-5 sm:p-6`} noValidate>
      <Field label="Business name" htmlFor="b-name"><input id="b-name" className={INPUT} value={form.name} onChange={set('name')} maxLength={120} required /></Field>
      <Field label="Your name" htmlFor="b-contact" optional><input id="b-contact" className={INPUT} value={form.contactName} onChange={set('contactName')} maxLength={80} /></Field>
      <Field label="Phone" htmlFor="b-phone" optional hint="Only our team sees this."><input id="b-phone" className={INPUT} inputMode="tel" value={form.contactPhone} onChange={set('contactPhone')} maxLength={20} /></Field>
      <Field label="Website" htmlFor="b-web" optional><input id="b-web" className={INPUT} value={form.website} onChange={set('website')} maxLength={200} placeholder="https://" /></Field>
      <Notice tone="info">Our team checks every business before it can send requirements. This usually takes a working day.</Notice>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className={BTN_PRIMARY} disabled={busy || !form.name.trim()}>{busy ? 'Sending…' : 'Add my business'}</button>
    </form>
  )
}

function Requirements() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listMyRequirements().then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [])
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Your requirements</h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/business/talent" className={BTN_GHOST}>Find people</Link>
          <Link to="/business/requirements/new" className={BTN_PRIMARY}>Send a requirement</Link>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && (
        <EmptyState icon="briefcase" title="No requirements yet" action={<Link to="/business/requirements/new" className={BTN_PRIMARY}>Send a requirement</Link>}>
          Tell us who you need. Our team reviews it and publishes it as a job.
        </EmptyState>
      )}
      {items?.length > 0 && (
        <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
          {items.map((r) => {
            const [tone, label] = STATUS[r.status] ?? ['neutral', r.status]
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{r.title}</p>
                  <p className="text-xs text-fg/50">Sent {formatDate(r.createdAt)}{r.status === 'rejected' && r.statusReason ? ` · ${r.statusReason}` : ''}</p>
                </div>
                <Badge tone={tone}>{label}</Badge>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Details({ business, onSaved }) {
  const [form, setForm] = useState({ contactName: business.contactName ?? '', contactPhone: business.contactPhone ?? '', website: business.website ?? '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const r = await saveMyBusiness({ version: business.version, data: form })
    setBusy(false)
    if (!r.ok) return setMsg(['error', r.status === 409 ? 'This changed in another tab. Reload and try again.' : errorMessage(r)])
    onSaved(r.data.business)
    setMsg(['ok', 'Saved.'])
  }
  if (business.role !== 'owner') return null
  return (
    <form onSubmit={save} className={`${CARD} space-y-4 p-5 sm:p-6`}>
      <h2 className="text-base font-semibold">Contact details</h2>
      <Field label="Contact name" htmlFor="d-name"><input id="d-name" className={INPUT} value={form.contactName} onChange={set('contactName')} maxLength={80} /></Field>
      <Field label="Phone" htmlFor="d-phone" hint="Only our team sees this."><input id="d-phone" className={INPUT} inputMode="tel" value={form.contactPhone} onChange={set('contactPhone')} maxLength={20} /></Field>
      <Field label="Website" htmlFor="d-web"><input id="d-web" className={INPUT} value={form.website} onChange={set('website')} maxLength={200} /></Field>
      {msg && <Notice tone={msg[0]}>{msg[1]}</Notice>}
      <button type="submit" className={BTN_GHOST} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  )
}

export default function Business() {
  const { me, loading } = useMe()
  const [business, setBusiness] = useState(undefined)
  useEffect(() => {
    document.title = 'For Businesses · YZI Works'
  }, [])
  const userId = me?.id
  useEffect(() => {
    if (!userId) return
    getMyBusiness().then((r) => setBusiness(r.ok ? r.data.business : null))
  }, [userId])

  const header = <PageHeader eyebrow="For Businesses" title="Find the right people" subtitle="Tell us who you need. We find, check and send you good candidates." />
  if (loading) return <MpShell><Spinner /></MpShell>
  if (!me) {
    return (
      <MpShell>
        {header}
        <div className="mt-8 max-w-xl">
          <EmptyState icon="building" title="Sign in with Google to add your business" action={<Link to="/signin?next=%2Fbusiness" className={BTN_PRIMARY}>Sign in</Link>}>
            A Google account proves your email, so we can trust who is asking.
          </EmptyState>
        </div>
      </MpShell>
    )
  }
  if (business === undefined) return <MpShell><Spinner /></MpShell>
  // Say it before the form, not after it: a WhatsApp sign in cannot add a business until Google proves the email.
  if (!business && me.emailVerified === false) {
    return (
      <MpShell>
        {header}
        <div className="mt-8 max-w-xl">
          <EmptyState icon="building" title="Continue with Google to add your business" action={<Link to="/signin?google=1&next=%2Fbusiness" className={BTN_PRIMARY}>Continue with Google</Link>}>
            You signed in with WhatsApp. A Google account proves your email, so we can trust who is asking.
          </EmptyState>
        </div>
      </MpShell>
    )
  }
  if (!business) {
    return (
      <MpShell>
        {header}
        <SignUpForm
          onDone={async (b) => {
            await getMe({ fresh: true })
            setBusiness(b)
          }}
        />
        <p className="mt-4 text-sm text-fg/55">Looking for work instead? <Link to="/jobs" className="text-accent-orange-fg hover:underline">Find work</Link></p>
      </MpShell>
    )
  }
  const state = business.approvalStatus
  return (
    <MpShell>
      <PageHeader eyebrow="For Businesses" title={business.name} subtitle={state === 'approved' ? 'Send requirements and follow them here.' : undefined} actions={<Badge tone={state === 'approved' ? 'ok' : state === 'pending' ? 'warn' : 'muted'}>{{ approved: 'Approved', pending: 'Waiting for approval', rejected: 'Not approved', suspended: 'Paused' }[state]}</Badge>} />
      <div className="mt-8 space-y-8">
        {state === 'pending' && <Notice tone="info">Thanks. Our team is checking your business. You can send requirements as soon as it is approved, usually within a working day.</Notice>}
        {state === 'rejected' && <Notice tone="warn">We could not approve this business{business.approvalReason ? `: ${business.approvalReason}` : '.'} Please contact us if you think this is a mistake.</Notice>}
        {state === 'suspended' && <Notice tone="warn">Your business is paused. Please contact us.</Notice>}
        {state === 'approved' && (
          <>
            <Requirements />
            <EngagementsCard title="People placed with you" />
            <div className="grid gap-4 md:grid-cols-2">
              <AssessmentCard kind="employer" />
              <Details business={business} onSaved={setBusiness} />
            </div>
          </>
        )}
        {state !== 'approved' && <div className="max-w-xl"><Details business={business} onSaved={setBusiness} /></div>}
      </div>
    </MpShell>
  )
}
