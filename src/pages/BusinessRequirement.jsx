import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import LocationPicker from '../components/marketplace/LocationPicker'
import { BTN_GHOST, BTN_PRIMARY, CARD, Field, INPUT, Notice, PageHeader, SELECT, Spinner, Switch } from '../components/marketplace/ui'
import { useMe } from '../components/marketplace/useMe'
import { draftRequirementFromJd, sendRequirement } from '../services/businessService'
import { JD_ACCEPT } from '../../netlify/lib/marketplace/jdDraft.js'
import { listPublicTags } from '../services/profileService'
import { errorMessage } from '../services/marketplaceApi'
import FieldError from '../components/forms/FieldError'
import { badClass, numberInput, useFieldForm } from '../components/forms/useFieldForm'
import { jobScreen } from '../../netlify/lib/fields/forms.js'

// Spec 0020: the job rules for the keys this page has; server field codes → page keys.
const KEYS = ['title', 'description', 'openings', 'payMin', 'payMax', 'startDate']
const CODE_TO_KEY = { title: 'title', description: 'description', openings: 'openings', pay_min_paise: 'payMin', pay_max_paise: 'payMax', start_date: 'startDate', pin_code: 'pinCode' }
const NUMBER_KEYS = new Set(['openings', 'payMin', 'payMax'])

const FIELD_WORDS = { title: 'the role title', description: 'what the person will do', work_mode: 'where the work is done', engagement_type_tag_id: 'the kind of work', city_tag_id: 'the city', pin_code: 'the PIN code', openings: 'how many people you need', pay_min_paise: 'the lowest pay', pay_max_paise: 'the highest pay', start_date: 'the start date' }
const JD_ERRORS = {
  unsupported_type: "We can't read that kind of file. Use a PDF, Word, Excel, PowerPoint, text file or a photo of the JD.",
  too_large: 'That file is too big. The limit is 10 MB (20,000 characters for pasted text).',
  empty: 'That file is empty.',
  employer_not_approved: 'Your business needs to be approved before you can send a requirement.',
}
const UNITS = [['month', 'a month'], ['day', 'a day'], ['hour', 'an hour'], ['week', 'a week'], ['project', 'per project']]

export default function BusinessRequirement() {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  const [types, setTypes] = useState([])
  const [cities, setCities] = useState([])
  const [form, setForm] = useState({ title: '', description: '', workMode: 'on_site', engagementTypeTagId: '', city: { pinCode: '', state: '', cityTagId: '', cityLabel: '' }, openings: '1', payMin: '', payMax: '', payUnit: 'month', startDate: '', showName: false })
  const [busy, setBusy] = useState(false)
  const fv = useFieldForm(jobScreen)
  const { checkAll } = fv
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [jdBusy, setJdBusy] = useState(false)
  const [jdError, setJdError] = useState('')
  const [jdNotes, setJdNotes] = useState([])
  const [jdText, setJdText] = useState('')
  const [draftedAt, setDraftedAt] = useState(0)
  const formRef = useRef(form)
  useEffect(() => {
    formRef.current = form
  }, [form])
  useEffect(() => {
    if (draftedAt) checkAll(formRef.current, { keys: KEYS, focus: false })
  }, [draftedAt, checkAll])
  const [jdPaste, setJdPaste] = useState(false)
  const set = (k) => (e) => {
    const v = NUMBER_KEYS.has(k) ? numberInput(e.target.value) : e.target.value // AC-2
    setForm((f) => {
      const next = { ...f, [k]: v }
      fv.change(k, v, next)
      return next
    })
  }
  const check = (k) => fv.blur(k, form)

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

  // Spec 0014: the JD fills the form, nothing is sent until the person presses Send.
  async function readJd(payload) {
    setJdError('')
    setJdNotes([])
    setJdBusy(true)
    const r = await draftRequirementFromJd(payload)
    setJdBusy(false)
    if (!r.ok) return setJdError(JD_ERRORS[r.data?.error] ?? errorMessage(r))
    const { draft, matches, notes, aiOk } = r.data
    const parts = [draft.description, draft.responsibilities && `What the person will do:\n${draft.responsibilities}`, draft.qualifications && `What they need:\n${draft.qualifications}`, draft.workHours && `Hours: ${draft.workHours}`]
    const rupees = (p) => (p == null ? '' : String(Math.round(p / 100)))
    if (aiOk) {
      setForm((f) => ({
        ...f,
        title: draft.title || f.title,
        description: parts.filter(Boolean).join('\n\n').slice(0, 10000) || f.description,
        workMode: draft.workMode ?? f.workMode,
        engagementTypeTagId: matches.typeTagId ?? f.engagementTypeTagId,
        city: matches.cityTagId ? { ...f.city, cityTagId: matches.cityTagId, state: cities.find((c) => c.id === matches.cityTagId)?.state ?? f.city.state, cityLabel: cities.find((c) => c.id === matches.cityTagId)?.label ?? f.city.cityLabel } : f.city,
        openings: String(draft.openings ?? f.openings),
        payMin: draft.payMinPaise == null ? f.payMin : rupees(draft.payMinPaise),
        payMax: draft.payMaxPaise == null ? f.payMax : rupees(draft.payMaxPaise),
        payUnit: draft.payUnit ?? f.payUnit,
        startDate: draft.startDate ?? f.startDate,
      }))
      // AC-13: a drafted value that breaks a rule shows its error straight away.
      setDraftedAt(Date.now())
    }
    setJdNotes(aiOk ? ['We filled in the form from your JD. Please check every field before you send it.', ...notes] : notes)
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (form.workMode !== 'remote' && !form.city.cityTagId) return setError('Pick the city from the list. If yours is missing, tell us at the end of the description.')
    // Spec 0020 (AC-3): every field checked, focus on the first problem.
    if (!fv.checkAll(form, { keys: KEYS })) return setError('Please fix the fields marked in red.')
    const rupees = (v) => (v === '' ? null : Number(String(v).replace(/,/g, '')) * 100)
    const min = rupees(form.payMin)
    const max = rupees(form.payMax)
    const hasPay = min !== null || max !== null
    setBusy(true)
    const r = await sendRequirement({
      title: form.title,
      description: form.description,
      workMode: form.workMode,
      engagementTypeTagId: form.engagementTypeTagId,
      cityTagId: form.city.cityTagId || null,
      pinCode: form.city.pinCode || null,
      openings: Number(form.openings) || 1,
      ...(hasPay ? { payMinPaise: min ?? max, payMaxPaise: max ?? min, payUnit: form.payUnit, payDisclosed: true } : {}),
      startDate: form.startDate || null,
      showName: form.showName,
    })
    setBusy(false)
    if (!r.ok) {
      if (r.data?.error === 'invalid') {
        fv.fromServer(r, CODE_TO_KEY)
        return setError(r.data.message || `Please check ${FIELD_WORDS[r.data.field] ?? 'the form'}.`)
      }
      if (r.status === 409) return setError('You already sent this requirement.')
      return setError(errorMessage(r))
    }
    setDone(true)
  }

  if (!me) return <MpShell><Spinner /></MpShell>
  if (done) {
    return (
      <MpShell>
        <PageHeader title="Requirement sent" subtitle="Our team will read it, call you if anything is unclear, and publish it as an opportunity." />
        <div className="mt-8 flex gap-3"><Link to="/business/requirements" className={BTN_PRIMARY}>Back to My Requirements</Link></div>
      </MpShell>
    )
  }
  return (
    <MpShell>
      <PageHeader title="Send a requirement" subtitle="Tell us who you need. Plain words are fine." actions={<Link to="/business/requirements" className={BTN_GHOST}>Back</Link>} />
      <section className={`${CARD} mt-8 max-w-2xl space-y-3 p-5 sm:p-6`} aria-label="Fill from a job description">
        <h2 className="text-base font-semibold">Have a job description?</h2>
        <p className="text-sm text-fg/60">Upload it and AI fills in the form below for you to check. PDF, Word, Excel, PowerPoint, text or a photo, up to 10 MB.</p>
        {jdPaste ? (
          <div className="space-y-2">
            <textarea aria-label="Job description text" className={`${INPUT} min-h-40`} value={jdText} onChange={(e) => setJdText(e.target.value)} maxLength={20000} placeholder="Paste the job description here" disabled={jdBusy} />
            <button type="button" className={BTN_PRIMARY} disabled={jdBusy || !jdText.trim()} onClick={() => readJd({ text: jdText })}>{jdBusy ? 'Reading…' : 'Fill the form'}</button>
          </div>
        ) : (
          <input type="file" accept={JD_ACCEPT} aria-label="Job description file" className="block w-full text-sm" disabled={jdBusy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) readJd({ file }) }} />
        )}
        <button type="button" className="text-xs text-fg/55 underline underline-offset-4" onClick={() => setJdPaste((v) => !v)}>{jdPaste ? 'Upload a file instead' : 'Paste the text instead'}</button>
        {jdBusy && <p className="text-sm text-fg/60" aria-live="polite">Reading your JD. This usually takes 10 to 40 seconds.</p>}
        {jdError && <Notice tone="error">{jdError}</Notice>}
        {jdNotes.length > 0 && <Notice tone="info"><ul className="list-disc space-y-1 pl-4">{jdNotes.map((n) => <li key={n}>{n}</li>)}</ul></Notice>}
      </section>
      <form onSubmit={submit} className={`${CARD} mt-6 max-w-2xl space-y-5 p-5 sm:p-6`} noValidate>
        <Field label="Role title" htmlFor="r-title"><input id="r-title" className={`${INPUT} ${badClass(fv, 'title')}`} value={form.title} onChange={set('title')} maxLength={120} required onBlur={check('title')} {...fv.props('title')} /><FieldError fv={fv} name="title" /></Field>
        <Field label="What will the person do?" htmlFor="r-desc"><textarea id="r-desc" className={`${INPUT} min-h-32 ${badClass(fv, 'description')}`} value={form.description} onChange={set('description')} maxLength={10000} required onBlur={check('description')} {...fv.props('description')} /><FieldError fv={fv} name="description" /></Field>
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
          <LocationPicker
            idPrefix="r-loc"
            pinHint="Fills the State and suggests a town."
            value={form.city}
            onChange={(city) => setForm((f) => ({ ...f, city }))}
          />
        )}
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="People needed" htmlFor="r-open"><input id="r-open" className={`${INPUT} ${badClass(fv, 'openings')}`} inputMode="numeric" value={form.openings} onChange={set('openings')} onBlur={check('openings')} {...fv.props('openings')} /><FieldError fv={fv} name="openings" /></Field>
          <Field label="Start date" htmlFor="r-start" optional><input id="r-start" type="date" className={`${INPUT} ${badClass(fv, 'startDate')}`} value={form.startDate} onChange={set('startDate')} onBlur={check('startDate')} {...fv.props('startDate')} /><FieldError fv={fv} name="startDate" /></Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg/85">Pay you can offer <span className="text-xs font-normal text-fg/40">Optional</span></legend>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Lowest pay in rupees" className={`${INPUT} w-32! ${badClass(fv, 'payMin')}`} inputMode="numeric" placeholder="₹ from" value={form.payMin} onChange={set('payMin')} onBlur={check('payMin')} {...fv.props('payMin')} />
            <input aria-label="Highest pay in rupees" className={`${INPUT} w-32! ${badClass(fv, 'payMax')}`} inputMode="numeric" placeholder="₹ to" value={form.payMax} onChange={set('payMax')} onBlur={check('payMax')} {...fv.props('payMax')} />
            <select aria-label="Pay period" className={`${SELECT} w-40!`} value={form.payUnit} onChange={set('payUnit')}>
              {UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <FieldError fv={fv} name="payMin" />
          <FieldError fv={fv} name="payMax" />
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
