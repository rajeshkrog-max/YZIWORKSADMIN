import { useEffect, useState } from 'react'
import { BTN_GHOST, CARD, Notice, Spinner } from './ui'
import { jobHistory } from '../../services/hrJobsService'
import { errorMessage } from '../../services/marketplaceApi'

// Keys are the column names the activity log stores (snake_case).
const FIELD_LABELS = {
  status: 'Status', active: 'Active', visible: 'Visible', masked: 'Masked', title: 'Title', description: 'Description',
  responsibilities: 'What they will do', qualifications: 'What they need', engagement_type_tag_id: 'Kind of work', city_tag_id: 'City', pin_code: 'PIN code',
  work_mode: 'Work mode', pay_min_paise: 'Pay from', pay_max_paise: 'Pay to', pay_unit: 'Pay per', pay_disclosed: 'Pay shown',
  openings: 'Openings', start_date: 'Start date', apply_by: 'Apply by', duration_value: 'Duration', duration_unit: 'Duration unit',
  experience_min_years: 'Experience', work_hours: 'Hours', perks: 'Perks', employer_id: 'Employer', jd_file_id: 'JD file', slug: 'Address',
  skill_tag_ids: 'Skills',
}
const VALUE_LABELS = {
  status: { draft: 'Draft', open: 'Open', paused: 'Paused', filled: 'Filled', closed: 'Closed' },
  work_mode: { on_site: 'On site', remote: 'Remote', hybrid: 'Hybrid', any: 'Any' },
}
const show = (field, v) => (v === true ? 'On' : v === false ? 'Off' : v == null || v === '' ? 'empty' : (VALUE_LABELS[field]?.[v] ?? String(v)))
const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Every change to a job, newest first (spec 0009 AC-11). */
export default function JobHistory({ jobRef, refreshKey }) {
  const [items, setItems] = useState(null)
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    jobHistory(jobRef).then((r) => {
      if (!r.ok) return setError(errorMessage(r))
      setItems(r.data.items)
      setNext(r.data.nextCursor)
    })
  }, [jobRef, refreshKey])
  async function more() {
    const r = await jobHistory(jobRef, { cursor: next })
    if (!r.ok) return setError(errorMessage(r))
    setItems((all) => [...all, ...r.data.items])
    setNext(r.data.nextCursor)
  }
  const line = (i) => {
    if (i.action === 'created') return 'Created the job'
    const label = FIELD_LABELS[i.field] ?? (i.field ? i.field.replace(/_/g, ' ') : 'Changed')
    if (i.field === 'description' || i.field === 'responsibilities' || i.field === 'qualifications') return `Edited ${label.toLowerCase()}`
    return `${label}: ${show(i.field, i.oldValue)} → ${show(i.field, i.newValue)}`
  }
  return (
    <section className="mt-10">
      <h2 className="mb-4 text-lg font-semibold">History</h2>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && !error && <Spinner label="Loading the history" />}
      {items && items.length === 0 && <p className="text-sm text-fg/55">No changes yet.</p>}
      {items && items.length > 0 && (
        <ol className={`${CARD} divide-y divide-fg/[0.07] text-sm`}>
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap gap-x-4 gap-y-1 px-5 py-3">
              <span className="w-32 shrink-0 text-xs text-fg/45">{when(i.at)}</span>
              <span className="min-w-0 flex-1 text-fg/85">
                {line(i)}
                {i.reason && <span className="text-fg/50"> · {i.reason}</span>}
              </span>
              <span className="text-xs text-fg/50">{i.actor}</span>
            </li>
          ))}
        </ol>
      )}
      {next && (
        <div className="mt-3 text-center">
          <button type="button" className={BTN_GHOST} onClick={more}>Show older</button>
        </div>
      )}
    </section>
  )
}
