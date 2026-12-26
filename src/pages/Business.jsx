import { useEffect, useState } from 'react'
import FieldError from '../components/forms/FieldError'
import { badClass, useFieldForm } from '../components/forms/useFieldForm'
import { employerForm } from '../../netlify/lib/fields/forms.js'
import { Link } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import AssessmentCard from '../components/marketplace/AssessmentCard'
import BusinessTeam from '../components/marketplace/BusinessTeam'
import PhoneVerify from '../components/marketplace/PhoneVerify'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, EmptyState, Field, INPUT, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { useMe } from '../components/marketplace/useMe'
import { isBusinessOnly } from '../components/marketplace/menuRules'
import { getMyBusiness, saveMyBusiness, signUpBusiness } from '../services/businessService'
import { getMe } from '../services/marketplaceAuthService'
import { errorMessage } from '../services/marketplaceApi'
import { usePageSeo } from '../hooks/usePageSeo'
import { PUBLIC_ROUTES_SEO } from '../config/seo'

const digitsOf = (v) => String(v ?? '').replace(/\D/g, '').slice(-10)

/** Words for a refused business phone (spec 0013 AC-4, AC-5). */
function phoneProblem(r) {
  if (r.data?.error === 'phone_not_verified') return 'Please confirm this number: press "Send code" and enter the code we send on WhatsApp.'
  if (r.data?.error === 'invalid' && r.data.field === 'contactPhone') return 'Please enter a valid 10 digit Indian mobile number.'
  return null
}

function SignUpForm({ onDone }) {
  const [form, setForm] = useState({ name: '', contactName: '', website: '' })
  const [phone, setPhone] = useState({ number: '', token: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fv = useFieldForm(employerForm) // spec 0020: business name, your name, website
  const set = (k) => (e) => {
    const v = e.target.value
    setForm((f) => ({ ...f, [k]: v }))
    fv.change(k, v)
  }
  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!fv.checkAll(form, { keys: ['name', 'contactName', 'website'] })) return
    setBusy(true)
    const r = await signUpBusiness({ ...form, contactPhone: digitsOf(phone.number), msg91Token: phone.token })
    setBusy(false)
    if (!r.ok) {
      if (phoneProblem(r)) return setError(phoneProblem(r))
      if (r.data?.error === 'invalid') {
        if (fv.fromServer(r, { name: 'name', contact_name: 'contactName', website: 'website' })) return
        return setError(r.data.field === 'name' ? 'Please enter your business name.' : 'Please check the details and try again.')
      }
      return setError(errorMessage(r))
    }
    onDone(r.data.business)
  }
  return (
    <form onSubmit={submit} className={`${CARD} mt-8 max-w-xl space-y-5 p-5 sm:p-6`} noValidate>
      <Field label="Business name" htmlFor="b-name"><input id="b-name" className={`${INPUT} ${badClass(fv, 'name')}`} value={form.name} onChange={set('name')} onBlur={fv.blur('name', form)} {...fv.props('name')} maxLength={120} required /><FieldError fv={fv} name="name" /></Field>
      <Field label="Your name" htmlFor="b-contact" optional><input id="b-contact" className={`${INPUT} ${badClass(fv, 'contactName')}`} value={form.contactName} onChange={set('contactName')} onBlur={fv.blur('contactName', form)} {...fv.props('contactName')} maxLength={120} /><FieldError fv={fv} name="contactName" /></Field>
      <Field label="WhatsApp number" htmlFor="b-phone" hint="Only our team sees this. We send a one time code to confirm it. If it is already the number on your account, no code is needed."><PhoneVerify id="b-phone" value={phone} onChange={setPhone} /></Field>
      <Field label="Website" htmlFor="b-web" optional><input id="b-web" className={`${INPUT} ${badClass(fv, 'website')}`} value={form.website} onChange={set('website')} onBlur={fv.blur('website', form)} {...fv.props('website')} maxLength={200} placeholder="acme.in" /><FieldError fv={fv} name="website" /></Field>
      <Notice tone="info">Our team checks every business before it can send requirements. This usually takes a working day.</Notice>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className={BTN_PRIMARY} disabled={busy || !form.name.trim() || digitsOf(phone.number).length !== 10}>{busy ? 'Sending…' : 'Add my business'}</button>
    </form>
  )
}

function Details({ business, onSaved }) {
  const [form, setForm] = useState({ contactName: business.contactName ?? '', website: business.website ?? '' })
  const [phone, setPhone] = useState({ number: business.contactPhone ?? '', token: null })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  // Spec 0020: a stored value that predates the rules gets a soft note until it is edited (AC-12).
  const [initial] = useState(() => ({ contactName: business.contactName ?? '', website: business.website ?? '' }))
  const fv = useFieldForm(employerForm, initial)
  // Save is only live when something differs from what is stored, so a saved form cannot look unsaved.
  const dirty =
    form.contactName !== (business.contactName ?? '') ||
    form.website !== (business.website ?? '') ||
    digitsOf(phone.number) !== digitsOf(business.contactPhone)
  const set = (k) => (e) => {
    setMsg(null)
    const v = e.target.value
    setForm((f) => ({ ...f, [k]: v }))
    fv.change(k, v)
  }
  async function save(e) {
    e.preventDefault()
    if (!dirty) return
    if (!fv.checkAll(form, { keys: ['contactName', 'website'] })) return
    setBusy(true)
    setMsg(null)
    // An unchanged number is sent back exactly as stored, so it needs no new code (spec 0013 AC-5).
    const changed = digitsOf(phone.number) !== digitsOf(business.contactPhone) || (business.contactPhone ?? '') === ''
    const data = changed ? { ...form, contactPhone: digitsOf(phone.number), msg91Token: phone.token } : { ...form, contactPhone: business.contactPhone }
    const r = await saveMyBusiness({ version: business.version, data })
    setBusy(false)
    if (!r.ok) {
      if (fv.fromServer(r, { contact_name: 'contactName', website: 'website' })) return
      return setMsg(['error', phoneProblem(r) ?? (r.status === 409 ? 'This changed in another tab. Reload and try again.' : errorMessage(r))])
    }
    onSaved(r.data.business)
    setMsg(['ok', 'Saved.'])
  }
  if (business.role !== 'owner') return null
  return (
    <form onSubmit={save} className={`${CARD} space-y-4 p-5 sm:p-6`}>
      <h2 className="text-base font-semibold">Contact details</h2>
      <Field label="Contact name" htmlFor="d-name"><input id="d-name" className={`${INPUT} ${badClass(fv, 'contactName')}`} value={form.contactName} onChange={set('contactName')} onBlur={fv.blur('contactName', form)} {...fv.props('contactName')} maxLength={120} /><FieldError fv={fv} name="contactName" /></Field>
      <Field label="WhatsApp number" htmlFor="d-phone" hint="Only our team sees this. Changing it needs a new code."><PhoneVerify id="d-phone" value={phone} onChange={(v) => { setMsg(null); setPhone(v) }} /></Field>
      <Field label="Website" htmlFor="d-web"><input id="d-web" className={`${INPUT} ${badClass(fv, 'website')}`} value={form.website} onChange={set('website')} onBlur={fv.blur('website', form)} {...fv.props('website')} maxLength={200} /><FieldError fv={fv} name="website" /></Field>
      {msg && <Notice tone={msg[0]}>{msg[1]}</Notice>}
      <button type="submit" className={BTN_GHOST} disabled={busy || !dirty}>{busy ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}</button>
    </form>
  )
}

export default function Business() {
  const { me, loading } = useMe()
  const [business, setBusiness] = useState(undefined)
  usePageSeo(PUBLIC_ROUTES_SEO['/business'])
  const userId = me?.id
  useEffect(() => {
    if (!userId) return
    getMyBusiness().then((r) => setBusiness(r.ok ? r.data.business : null))
  }, [userId])

  const header = <PageHeader title="Find the right people" subtitle="Tell us who you need. We find, check and send you good candidates." />
  if (loading) return <MpShell>{header}<div className="mt-8"><Spinner /></div></MpShell>
  if (!me) {
    return (
      <MpShell>
        {header}
        <div className="mt-8 max-w-xl">
          <EmptyState icon3d="business" title="Add your business" action={<Link to="/signin?new=1&next=%2Fbusiness" className={BTN_PRIMARY}>Sign up</Link>}>
            Create your account in a minute. Our team checks every business before it can send requirements.
          </EmptyState>
        </div>
      </MpShell>
    )
  }
  if (business === undefined) return <MpShell><Spinner /></MpShell>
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
        {!isBusinessOnly(me) && <p className="mt-4 text-sm text-fg/55">Looking for work instead? <Link to="/work" className="text-accent-orange-fg hover:underline">Find work</Link></p>}
      </MpShell>
    )
  }
  const state = business.approvalStatus
  return (
    <MpShell>
      <PageHeader title={business.name} subtitle={state === 'approved' ? 'Your business on YZI Works.' : undefined} actions={<Badge tone={state === 'approved' ? 'ok' : state === 'pending' ? 'warn' : 'muted'}>{{ approved: 'Approved', pending: 'Waiting for approval', rejected: 'Not approved', suspended: 'Paused' }[state]}</Badge>} />
      <div className="mt-8 space-y-8">
        {state === 'pending' && <Notice tone="info">Thanks. Our team is checking your business. You can send requirements as soon as it is approved, usually within a working day.</Notice>}
        {state === 'rejected' && <Notice tone="warn">We could not approve this business{business.approvalReason ? `: ${business.approvalReason}` : '.'} Please contact us if you think this is a mistake.</Notice>}
        {state === 'suspended' && <Notice tone="warn">Your business is paused. Please contact us.</Notice>}
        {state === 'approved' && (
          <>
            <section className={`${CARD} flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6`}>
              <div>
                <h2 className="text-base font-semibold">Requirements</h2>
                <p className="mt-1 text-sm text-fg/60">Send a requirement and follow every one you sent, with the people placed with you.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to="/business/requirements" className={BTN_GHOST}>My Requirements</Link>
                <Link to="/business/talent" className={BTN_GHOST}>Find people</Link>
                <Link to="/business/requirements/new" className={BTN_PRIMARY}>Send a requirement</Link>
              </div>
            </section>
            <div className="grid gap-4 md:grid-cols-2">
              <AssessmentCard kind="employer" />
              <Details business={business} onSaved={setBusiness} />
            </div>
          </>
        )}
        {state !== 'approved' && <div className="max-w-xl"><Details business={business} onSaved={setBusiness} /></div>}
        <BusinessTeam />
      </div>
    </MpShell>
  )
}
