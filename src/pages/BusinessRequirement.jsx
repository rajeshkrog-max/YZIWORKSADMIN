import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import CityPicker from '../components/marketplace/CityPicker'
import { BTN_GHOST, BTN_PRIMARY, CARD, Field, INPUT, Notice, PageHeader, SELECT, Spinner, Switch } from '../components/marketplace/ui'
import { useMe } from '../components/marketplace/useMe'
import { sendRequirement } from '../services/businessService'
import { listPublicTags } from '../services/profileService'
import { errorMessage } from '../services/marketplaceApi'

const FIELD_WORDS = { title: 'the job title', description: 'what the person will do', work_mode: 'where the work is done', engagement_type_tag_id: 'the kind of work', city_tag_id: 'the city', openings: 'how many people you need', pay_min_paise: 'the lowest pay', pay_max_paise: 'the highest pay', start_date: 'the start date' }
const UNITS = [['month', 'a month'], ['day', 'a day'], ['hour', 'an hour'], ['week', 'a week'], ['project', 'per project']]

export default function BusinessRequirement() {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  const [types, setTypes] = useState([])
  const [cities, setCities] = useState([])
  const [form, setForm] = useState({ title: '', description: '', workMode: 'on_site', engagementTypeTagId: '', city: { cityTagId: '', newCity: '' }, openings: '1', payMin: '', payMax: '', payUnit: 'month', startDate: '', showName: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  useEffect(() => {
    document.title = 'Send a requirement · YZI Works'
  }, [])
  useEffect(() => {
    if (!loading && !me) navigate('/signin?next=%2Fbusiness%2Frequirements%2Fnew', { replace: true })
  }, [loading, me, navigate])
  useEffect(() => {
    if (!me) return
    listPublicTags('engagement_type').then((r) => r.ok && setTypes(r.data.items))
    listPublicTags('city', { limit: 500 }).then((r) => r.ok && setCities(r.data.items))
  }, [me])

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (form.workMode !== 'remote' && !form.city.cityTagId) return setError('Pick the city from the list. If yours is missing, tell us at the end of the description.')
    const rupees = (v) => (v === '' ? null : Math.round(Number(v) * 100))
    const min = rupees(form.payMin)
    const max = rupees(form.payMax)
    if ([min, max].some((v) => v !== null && (!Number.isFinite(v) || v < 0))) return setError('Pay must be a number.')
    const hasPay = min !== null || max !== null
    setBusy(true)
    const r = await sendRequirement({
      title: form.title,
      description: form.description,
      workMode: form.workMode,
      engagementTypeTagId: form.engagementTypeTagId,
      cityTagId: form.city.cityTagId || null,
      openings: Number(form.openings) || 1,
      ...(hasPay ? { payMinPaise: min ?? max, payMaxPaise: max ?? min, payUnit: form.payUnit, payDisclosed: true } : {}),
      startDate: form.startDate || null,
      showName: form.showName,
    })
    setBusy(false)
    if (!r.ok) {
      if (r.data?.error === 'invalid') return setError(`Please check ${FIELD_WORDS[r.data.field] ?? 'the form'}.`)
      if (r.status === 409) return setError('You already sent this requirement.')
      return setError(errorMessage(r))
    }
    setDone(true)
  }

  if (!me) return <MpShell><Spinner /></MpShell>
  if (done) {
    return (
      <MpShell>
        <PageHeader eyebrow="For Businesses" title="Requirement sent" subtitle="Our team will read it, call you if anything is unclear, and publish it as a job." />
        <div className="mt-8 flex gap-3"><Link to="/business" className={BTN_PRIMARY}>Back to my business</Link></div>
      </MpShell>
    )
  }
  return (
    <MpShell>
      <PageHeader eyebrow="For Businesses" title="Send a requirement" subtitle="Tell us who you need. Plain words are fine." actions={<Link to="/business" className={BTN_GHOST}>Back</Link>} />
      <form onSubmit={submit} className={`${CARD} mt-8 max-w-2xl space-y-5 p-5 sm:p-6`} noValidate>
        <Field label="Job title" htmlFor="r-title"><input id="r-title" className={INPUT} value={form.title} onChange={set('title')} maxLength={120} required /></Field>
        <Field label="What will the person do?" htmlFor="r-desc"><textarea id="r-desc" className={`${INPUT} min-h-32`} value={form.description} onChange={set('description')} maxLength={10000} required /></Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Kind of work" htmlFor="r-type">
            <select id="r-type" className={SELECT} value={form.engagementTypeTagId} onChange={set('engagementTypeTagId')} required>
              <option value="">Choose</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Where is the work?" htmlFor="r-mode">
            <select id="r-mode" className={SELECT} value={form.workMode} onChange={set('workMode')}>
              <option value="on_site">On site</option>
              <option value="hybrid">Hybrid</option>
              <option value="remote">Remote</option>
            </select>
          </Field>
        </div>
        {form.workMode !== 'remote' && (
          <Field label="City" htmlFor="r-city"><CityPicker id="r-city" cities={cities} value={form.city} onChange={(city) => setForm((f) => ({ ...f, city }))} /></Field>
        )}
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="People needed" htmlFor="r-open"><input id="r-open" className={INPUT} inputMode="numeric" value={form.openings} onChange={set('openings')} /></Field>
          <Field label="Start date" htmlFor="r-start" optional><input id="r-start" type="date" className={INPUT} value={form.startDate} onChange={set('startDate')} /></Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg/85">Pay you can offer <span className="text-xs font-normal text-fg/40">Optional</span></legend>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Lowest pay in rupees" className={`${INPUT} w-32!`} inputMode="numeric" placeholder="₹ from" value={form.payMin} onChange={set('payMin')} />
            <input aria-label="Highest pay in rupees" className={`${INPUT} w-32!`} inputMode="numeric" placeholder="₹ to" value={form.payMax} onChange={set('payMax')} />
            <select aria-label="Pay period" className={`${SELECT} w-40!`} value={form.payUnit} onChange={set('payUnit')}>
              {UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        </fieldset>
        <div className="flex items-start justify-between gap-4 rounded-xl border border-fg/10 p-4">
          <div>
            <p className="text-sm font-medium">Show our company name</p>
            <p className="mt-1 text-xs text-fg/55">Off keeps your name hidden from people who are not signed in. Our team can change this before publishing.</p>
          </div>
          <Switch checked={form.showName} onChange={(v) => setForm((f) => ({ ...f, showName: v }))} label="Show our company name" />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" className={BTN_PRIMARY} disabled={busy || !form.title.trim() || !form.description.trim() || !form.engagementTypeTagId}>{busy ? 'Sending…' : 'Send to YZI'}</button>
      </form>
    </MpShell>
  )
}
