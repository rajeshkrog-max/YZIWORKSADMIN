import { useState } from 'react'
import { BTN_GHOST, BTN_PRIMARY, Badge, Field, INPUT, Notice, Section } from './ui'
import { changeJobStatus } from '../../services/hrJobsService'
import { errorMessage } from '../../services/marketplaceApi'

const STATUS_LABEL = { draft: 'Draft', open: 'Open', paused: 'Paused', filled: 'Filled', closed: 'Closed' }
const STATUS_TONE = { draft: 'info', open: 'ok', paused: 'warn', filled: 'brand', closed: 'muted' }
/** The moves HR can make from each status (spec 0009 AC-10). [to, label, primary, needs reason] */
const MOVES = {
  draft: [['open', 'Publish', true, false], ['closed', 'Discard draft', false, false]],
  open: [['paused', 'Pause', false, false], ['filled', 'Mark filled', false, false], ['closed', 'Close', false, true]],
  paused: [['open', 'Reopen', true, false], ['filled', 'Mark filled', false, false], ['closed', 'Close', false, true]],
  filled: [['open', 'Reopen', true, false], ['closed', 'Close', false, true]],
  closed: [],
}

/** A job's status and its moves, with confirm and reason (spec 0009 AC-8, AC-10). */
export default function JobStatusBar({ job, onChange }) {
  const [pending, setPending] = useState(null) // [to, label, primary, needsReason]
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const moves = MOVES[job.status] ?? []

  async function run(move, why) {
    setError('')
    setBusy(true)
    const r = await changeJobStatus(job.ref, { version: job.version, to: move[0], reason: why || undefined })
    setBusy(false)
    if (r.status === 409) return setError('This job changed in another tab. Reload to see the latest.')
    if (!r.ok) {
      const code = r.data?.error
      if (code === 'employer_not_approved') return setError('This employer is pending or suspended, so the job cannot go live.')
      if (code === 'reason_required') return setError('Please give a short reason for closing.')
      return setError(errorMessage(r))
    }
    setPending(null)
    setReason('')
    onChange(r.data.job)
  }

  function start(move) {
    const [to] = move
    if (to === 'closed' && job.status === 'draft') {
      if (window.confirm('Discard this draft? It cannot be published later.')) run(move, '')
      return
    }
    if (to === 'closed' || to === 'paused' || to === 'filled') return setPending(move)
    run(move, '')
  }

  return (
    <Section title="Status">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={STATUS_TONE[job.status] ?? 'neutral'}>{STATUS_LABEL[job.status] ?? job.status}</Badge>
        {job.statusReason && <span className="text-xs text-fg/50">Reason: {job.statusReason}</span>}
      </div>
      {job.status === 'draft' && <p className="mt-3 text-xs text-fg/55">A draft is never shown to candidates. Publish it, then switch Visible on when it is ready.</p>}
      {pending ? (
        <div className="mt-4 space-y-3">
          <Field label={pending[3] ? 'Reason (needed, it is final)' : 'Reason (optional)'} htmlFor="status-reason">
            <input id="status-reason" className={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} autoFocus />
          </Field>
          <div className="flex gap-2">
            <button type="button" className={BTN_PRIMARY} disabled={busy || (pending[3] && reason.trim().length < 2)} onClick={() => run(pending, reason.trim())}>
              {busy ? 'Saving…' : pending[1]}
            </button>
            <button type="button" className={BTN_GHOST} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        moves.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {moves.map((m) => (
              <button key={m[0]} type="button" className={m[2] ? BTN_PRIMARY : BTN_GHOST} disabled={busy} onClick={() => start(m)}>
                {m[1]}
              </button>
            ))}
          </div>
        )
      )}
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </Section>
  )
}
