import { useEffect, useState } from 'react'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, INPUT, Notice } from './ui'
import { formatDate } from './format'
import { getAvailability, saveAvailability } from '../../services/myWorkService'
import { errorMessage } from '../../services/marketplaceApi'
import { AVAILABILITY_OPTIONS } from '../../../netlify/lib/marketplace/availability.js'
import { availabilityForm } from '../../../netlify/lib/fields/forms.js'
import { formErrors } from '../../../netlify/lib/fields/parseForm.js'

/** One tap availability on My Work (scope 34). Shows nothing until the person has a profile. */
export default function AvailabilityCard() {
  const [current, setCurrent] = useState(null)
  const [date, setDate] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    getAvailability().then((r) => {
      if (!r.ok) return
      setCurrent(r.data.availability)
      setDate(r.data.availability?.availableFrom ?? '')
    })
  }, [])

  if (!current) return null

  async function save(availability, availableFrom) {
    setError('')
    // Spec 0020 (AC-11): the same rule as the server; a stored date sent back unchanged still passes.
    const problem = formErrors(availabilityForm, { availability, availableFrom }, { before: current }).availableFrom
    if (problem) return setError(problem)
    setBusy(true)
    const r = await saveAvailability({ availability, availableFrom })
    setBusy(false)
    if (!r.ok) return setError(r.data?.message || (r.data?.field === 'available_from' ? 'Pick a date from today onwards.' : errorMessage(r)))
    setCurrent(r.data.availability)
    setPicking(false)
  }

  return (
    <section className={`${CARD} p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Can you take work?</h2>
        {current.stale && <Badge tone="warn" icon="alert">Is this still right?</Badge>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Your availability">
        {AVAILABILITY_OPTIONS.map(([value, label]) => (
          <Chip
            key={value}
            on={picking ? value === 'available_from' : current.availability === value}
            onClick={() => {
              if (busy) return
              if (value === 'available_from') return setPicking(true)
              setPicking(false)
              save(value)
            }}
          >
            {label}
          </Chip>
        ))}
      </div>
      {(picking || current.availability === 'available_from') && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Available from" className={`${INPUT} w-auto`} value={date} onChange={(e) => setDate(e.target.value)} />
          <button type="button" className={BTN_PRIMARY} disabled={busy || !date} onClick={() => save('available_from', date)}>Save date</button>
        </div>
      )}
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-fg/50">
        <span>Last updated {formatDate(current.updatedAt)}</span>
        {current.stale && !picking && (
          <button type="button" className={`${BTN_GHOST} py-1 text-xs`} disabled={busy} onClick={() => save(current.availability, current.availableFrom ?? undefined)}>Yes, still right</button>
        )}
      </div>
    </section>
  )
}
