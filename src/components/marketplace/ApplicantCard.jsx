import { useState } from 'react'
import { Badge, Notice, PersonAvatar, SELECT } from './ui'
import Icon from './icons'
import { formatDate, formatPay } from './format'
import { FINAL_MOVES, HR_STATUS_LABELS, hrMoves } from '../../../netlify/lib/marketplace/matchRules.js'
import { TRANSITIONS } from '../../../netlify/lib/marketplace/transitions.js'
import { applicantResumeUrl, setApplicationStatus } from '../../services/hrJobsService'
import { errorMessage } from '../../services/marketplaceApi'

const AVAILABILITY = { available_now: 'Available now', available_from: 'Available from', not_available: 'Not available' }
const STATUS_TONE = { applied: 'neutral', shortlisted: 'info', interviewing: 'brand', selected: 'ok', rejected: 'muted', withdrawn: 'muted' }

/** One applicant on the HR job page (spec 0008 AC-18, AC-19). */
export default function ApplicantCard({ applicant, onChange }) {
  const a = applicant
  const p = a.profile
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const moves = hrMoves(TRANSITIONS, a.status)

  async function move(status) {
    if (!status) return
    let reason
    if (FINAL_MOVES.includes(status)) {
      if (!window.confirm(`Mark ${a.name || 'this person'} as ${HR_STATUS_LABELS[status]}? This cannot be undone.`)) return
      if (status === 'rejected') reason = window.prompt('A short reason, for HR only (optional):') ?? undefined
    }
    setError('')
    setBusy(true)
    const r = await setApplicationStatus(a.applicationId, { version: a.version, status, reason })
    setBusy(false)
    if (r.status === 409) return setError('Someone changed this applicant just now. Reload to see the latest.')
    if (!r.ok) return setError(errorMessage(r))
    onChange({ ...a, status: r.data.application.status, version: r.data.application.version, statusReason: r.data.application.statusReason })
  }

  const availability = p ? [AVAILABILITY[p.availability], p.availability === 'available_from' ? formatDate(p.availableFrom) : '', p.hoursPerWeek ? `${p.hoursPerWeek} h a week` : ''].filter(Boolean).join(' · ') : ''
  const pay = p?.expectedPayPaise ? formatPay({ minPaise: p.expectedPayPaise, unit: p.expectedPayUnit }) : ''

  return (
    <li className="flex flex-col gap-4 px-5 py-5 sm:flex-row">
      <PersonAvatar name={a.name} email={a.email} className="h-10 w-10 text-sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{a.name || 'No name'}</span>
          <Badge tone={STATUS_TONE[a.status] ?? 'neutral'}>{HR_STATUS_LABELS[a.status] ?? a.status}</Badge>
          <span className="text-xs text-fg/45">Applied {formatDate(a.appliedAt)}</span>
        </div>
        {p?.headline && <p className="mt-1 text-sm text-fg/80">{p.headline}</p>}
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg/70">
          <a className="inline-flex items-center gap-1.5 hover:text-fg hover:underline underline-offset-2" href={`mailto:${a.email}`}><Icon name="mail" className="h-3.5 w-3.5 text-fg/40" />{a.email}</a>
          {a.phone && <a className="inline-flex items-center gap-1.5 hover:text-fg hover:underline underline-offset-2" href={`tel:${a.phone}`}><Icon name="phone" className="h-3.5 w-3.5 text-fg/40" />{a.phone}</a>}
          {p?.city && <span className="inline-flex items-center gap-1.5"><Icon name="pin" className="h-3.5 w-3.5 text-fg/40" />{p.city.label}</span>}
        </div>
        {p ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {p.engagementTypes.map((t) => <Badge key={t.id} tone="brand">{t.label}</Badge>)}
            {p.skills.map((t) => <Badge key={t.id}>{t.label}</Badge>)}
          </div>
        ) : (
          <p className="mt-2 text-xs text-fg/45">No profile to show: this person has not shared a profile, or has turned sharing off.</p>
        )}
        {(availability || pay) && <p className="mt-2 text-xs text-fg/55">{[availability, pay && `Expects ${pay}`].filter(Boolean).join(' · ')}</p>}
        {a.note && <p className="mt-3 whitespace-pre-line rounded-xl bg-fg/[0.04] px-3 py-2 text-sm text-fg/75">{a.note}</p>}
        {a.statusReason && <p className="mt-2 text-xs text-fg/50">Reason: {a.statusReason}</p>}
        {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      </div>
      <div className="flex shrink-0 flex-row items-start gap-2 sm:w-44 sm:flex-col">
        {moves.length > 0 && (
          <select aria-label={`Move ${a.name || 'applicant'}`} className={`${SELECT} py-2`} value="" disabled={busy} onChange={(e) => move(e.target.value)}>
            <option value="">{busy ? 'Saving…' : 'Move to…'}</option>
            {moves.map((m) => <option key={m} value={m}>{HR_STATUS_LABELS[m]}</option>)}
          </select>
        )}
        {p?.hasResume && (
          <a href={applicantResumeUrl(a.applicationId)} className="inline-flex items-center gap-1.5 rounded-full border border-fg/15 px-3 py-2 text-sm text-fg/80 hover:border-fg/30 hover:text-fg">
            <Icon name="download" className="h-4 w-4" /> Résumé
          </a>
        )}
      </div>
    </li>
  )
}
