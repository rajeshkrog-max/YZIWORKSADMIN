import { useEffect, useState } from 'react'
import { BTN_TEXT, Badge, Field, INPUT } from './ui'
import Icon from './icons'
import { searchEmployers } from '../../services/hrJobsService'
import FieldError from '../forms/FieldError'
import { badClass, phoneInput, useFieldForm } from '../forms/useFieldForm'
import { employerForm } from '../../../netlify/lib/fields/forms.js'

/**
 * The employer step of intake (spec 0009 AC-6): pick an approved employer, or add a new one with optional
 * contact details. Close matches show before adding, to avoid duplicates.
 * value: { mode: 'existing', id, name } | { mode: 'new', name, contactName, contactPhone, website }
 */
export default function EmployerPicker({ value, onChange, suggested }) {
  const [q, setQ] = useState(value?.mode === 'new' ? '' : suggested ?? '')
  const [results, setResults] = useState([])
  const fv = useFieldForm(employerForm) // spec 0020: a new employer's name, contact, phone and website
  // While adding a new employer, the name being typed is searched too, so close matches stay in view.
  const term = (value?.mode === 'new' ? value.name ?? '' : q).trim()

  useEffect(() => {
    if (term.length < 2) return
    let alive = true
    const id = setTimeout(() => {
      searchEmployers(term).then((r) => alive && setResults(r.data?.items ?? []))
    }, 250)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [term])
  const shown = term.length >= 2 ? results : []

  if (value?.mode === 'existing') {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-fg/12 bg-fg/[0.03] px-3.5 py-2.5">
        <Icon name="building" className="h-4 w-4 text-fg/45" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{value.name}</span>
        <Badge tone="ok">Existing employer</Badge>
        <button type="button" className={BTN_TEXT} onClick={() => onChange(null)}>Change</button>
      </div>
    )
  }

  if (value?.mode === 'new') {
    const set = (k) => (e) => {
      const v = k === 'contactPhone' ? phoneInput(e.target.value) : e.target.value // AC-2
      onChange({ ...value, [k]: v })
      fv.change(k, v)
    }
    const wire = (k) => ({ className: `${INPUT} ${badClass(fv, k)}`, onBlur: fv.blur(k, value), ...fv.props(k) })
    return (
      <div className="space-y-3 rounded-xl border border-fg/12 bg-fg/[0.03] p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">New employer</span>
          <button type="button" className={BTN_TEXT} onClick={() => onChange(null)}>Pick an existing one</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company name" htmlFor="emp-name">
            <input id="emp-name" {...wire('name')} value={value.name} onChange={set('name')} maxLength={120} /><FieldError fv={fv} name="name" />
          </Field>
          <Field label="Contact person" optional htmlFor="emp-contact">
            <input id="emp-contact" {...wire('contactName')} value={value.contactName} onChange={set('contactName')} maxLength={120} /><FieldError fv={fv} name="contactName" />
          </Field>
          <Field label="Contact phone" optional htmlFor="emp-phone">
            <input id="emp-phone" {...wire('contactPhone')} inputMode="tel" value={value.contactPhone} onChange={set('contactPhone')} /><FieldError fv={fv} name="contactPhone" />
          </Field>
          <Field label="Website" optional htmlFor="emp-web">
            <input id="emp-web" {...wire('website')} value={value.website} onChange={set('website')} maxLength={200} /><FieldError fv={fv} name="website" />
          </Field>
        </div>
        {shown.length > 0 && (
          <div className="rounded-lg border border-yzi-orange/25 bg-yzi-orange/[0.05] p-3">
            <p className="text-xs font-medium text-fg/75">Already on the list. Pick one if it is the same company:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {shown.map((e) => (
                <button key={e.id} type="button" className="inline-flex items-center gap-1.5 rounded-full border border-fg/12 bg-card px-3 py-1 text-xs hover:border-fg/30" onClick={() => onChange({ mode: 'existing', id: e.id, name: e.name })}>
                  <Icon name="building" className="h-3.5 w-3.5 text-fg/45" /> {e.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="text-xs text-fg/50">Contact details stay internal. If a company with this name exists, it is used instead.</p>
      </div>
    )
  }

  return (
    <div>
      <label className="relative block">
        <span className="sr-only">Find the employer</span>
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/40" />
        <input className={`${INPUT} pl-10`} placeholder="Type the company name" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {shown.length > 0 && (
        <ul className="mt-2 divide-y divide-fg/[0.07] rounded-xl border border-fg/10">
          {shown.map((e) => (
            <li key={e.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm hover:bg-fg/[0.04]" onClick={() => onChange({ mode: 'existing', id: e.id, name: e.name })}>
                <Icon name="building" className="h-4 w-4 text-fg/40" /> {e.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className={`${BTN_TEXT} mt-2`}
        onClick={() => onChange({ mode: 'new', name: term || suggested || '', contactName: '', contactPhone: '', website: '' })}
      >
        <Icon name="plus" className="h-4 w-4" /> Add a new employer{term ? ` "${term}"` : ''}
      </button>
      {term.length >= 2 && shown.length === 0 && <p className="mt-1 text-xs text-fg/50">No approved employer starts with that name.</p>}
    </div>
  )
}
