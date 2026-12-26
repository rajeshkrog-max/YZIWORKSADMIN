import { useState } from 'react'
import { BTN_GHOST, BTN_PRIMARY, Badge, INPUT, Notice, PersonAvatar, SELECT } from './ui'
import Icon from './icons'
import { formatDate, formatPay } from './format'
import { FINAL_MOVES, HR_STATUS_LABELS, hrMoves } from '../../../netlify/lib/marketplace/matchRules.js'
import { TRANSITIONS } from '../../../netlify/lib/marketplace/transitions.js'
import { Link } from 'react-router-dom'
import { adminMoveApplication, applicantResumeUrl, setApplicationStatus } from '../../services/hrJobsService'
import { createEngagement } from '../../services/fulfilmentService'
import { useMe } from './useMe'
import { errorMessage } from '../../services/marketplaceApi'
import { applicationMoveForm } from '../../../netlify/lib/fields/forms.js'
import { formErrors } from '../../../netlify/lib/fields/parseForm.js'

const AVAILABILITY = { available_now: 'Available now', available_from: 'Available from', not_available: 'Not available' }
const STATUS_TONE = { applied: 'neutral', shortlisted: 'info', interviewing: 'brand', selected: 'ok', rejected: 'muted', withdrawn: 'muted' }

/** One applicant on the HR job page (spec 0008 AC-18, AC-19). */
export default function ApplicantCard({ applicant, onChange }) {
  const a = applicant
  const p = a.profile
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Spec 0010 AC-6: Interviewing asks for the interview date and time before it moves.
  const [askTime, setAskTime] = useState(false)
  const [when, setWhen] = useState('')
  // Admins and owners also send people to the business and mark them Selected (HR's own menu stops short).
  const { me } = useMe()
  const admin = Boolean(me?.roles?.admin || me?.roles?.owner)
  const [placement, setPlacement] = useState(null)
  const moves = admin
    ? Object.entries(TRANSITIONS.application[a.status] ?? {}).filter(([to, rule]) => rule.actors.includes('admin') && to !== 'withdrawn').map(([to]) => to)
    : hrMoves(TRANSITIONS, a.status)

  async function startPlacement() {
    setError('')
    setBusy(true)
    const r = await createEngagement(a.applicationId)
    setBusy(false)
    if (!r.ok) return setError(r.data?.error === 'engagement_exists' ? 'A placement already exists for this person.' : errorMessage(r))
    setPlacement(r.data.engagement.id)
  }

  async function move(status, interviewAt) {
    if (!status) return
    if (status === 'interviewing' && !interviewAt) return setAskTime(true)
    let reason
    if (FINAL_MOVES.includes(status)) {
      if (!window.confirm(`Mark ${a.name || 'this person'} as ${HR_STATUS_LABELS[status]}? This cannot be undone.`)) return
      if (status === 'rejected') reason = window.prompt('A short reason, for the recruitment team only (optional):') ?? undefined
    }
    // Spec 0020 (AC-9, AC-11): the reason holds no contact details; the interview is from now to a year ahead.
    const problems = formErrors(applicationMoveForm, { reason, interviewAt })
    const problem = problems.reason ?? problems.interviewAt
    if (problem) return setError(problem)
    setError('')
    setBusy(true)
    const r = await (admin ? adminMoveApplication(a.applicationId, { version: a.version, to: status, reason, interviewAt }) : setApplicationStatus(a.applicationId, { version: a.version, status, reason, interviewAt }))
    setBusy(false)
    if (r.status === 409) return setError('Someone changed this applicant just now. Reload to see the latest.')
    if (r.data?.field === 'interview_at' || (admin && r.data?.error === 'invalid')) return setError('Please pick the interview date and time.')
    if (!r.ok) return setError(r.data?.message || errorMessage(r))
    setAskTime(false)
    setWhen('')
    const app = r.data.application
    onChange({ ...a, status: app.status, version: app.version, statusReason: app.statusReason, interviewAt: app.interviewAt ?? a.interviewAt })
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
          {p?.city && <span className="inline-flex items-center gap-1.5"><Icon name="pin" className="h-3.5 w-3.5 text-fg/40" />{p.city.label}{p.pinCode ? ` · ${p.pinCode}` : ''}</span>}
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
        {a.interviewAt && (
          <p className="mt-2 text-xs text-fg/65">
            Interview: {new Date(a.interviewAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </p>
        )}
        {askTime && (
          <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-fg/[0.04] p-3">
            <label className="text-sm text-fg/80">
              <span className="mb-1 block text-xs text-fg/60">Interview date and time</span>
              <input type="datetime-local" className={`${INPUT} py-2 text-sm`} value={when} onChange={(e) => setWhen(e.target.value)} />
            </label>
            <button type="button" className={BTN_PRIMARY} disabled={!when || busy} onClick={() => move('interviewing', new Date(when).toISOString())}>
              {busy ? 'Saving…' : 'Set interview'}
            </button>
            <button type="button" className={BTN_GHOST} onClick={() => setAskTime(false)}>Cancel</button>
          </div>
        )}
        {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      </div>
      <div className="flex shrink-0 flex-row items-start gap-2 sm:w-44 sm:flex-col">
        {moves.length > 0 && (
          <select aria-label={`Move ${a.name || 'applicant'}`} className={`${SELECT} py-2`} value="" disabled={busy} onChange={(e) => move(e.target.value)}>
            <option value="">{busy ? 'Saving…' : 'Move to…'}</option>
            {moves.map((m) => <option key={m} value={m}>{HR_STATUS_LABELS[m] ?? m}</option>)}
          </select>
        )}
        {admin && a.status === 'selected' && (
          placement ? (
            <Link to="/recruitment/engagements" className={BTN_GHOST}>Open placement</Link>
          ) : (
            <button type="button" className={BTN_GHOST} disabled={busy} onClick={startPlacement}>Start placement</button>
          )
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
