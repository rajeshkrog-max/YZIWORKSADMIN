import { useRef, useState } from 'react'
import { BTN_GHOST, Notice, Section } from './ui'
import Icon from './icons'
import { formatDate } from './format'
import { MY_RESUME_URL, removeMyResume, uploadMyResume } from '../../services/profileService'
import { errorMessage } from '../../services/marketplaceApi'

const MAX = 5 * 1024 * 1024
const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** One PDF résumé on the profile (spec 0008 AC-12). Needs a saved profile first. */
export default function ResumeBlock({ hasProfile, resume, onChange }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function pick(file) {
    setError('')
    if (!file) return
    if (file.size > MAX) return setError('That file is over 5 MB. Please upload a smaller PDF.')
    setBusy(true)
    const r = await uploadMyResume(file)
    setBusy(false)
    if (input.current) input.current.value = ''
    if (!r.ok) {
      const code = r.data?.error
      if (code === 'not_pdf') return setError('That file is not a PDF. Please save your résumé as a PDF and try again.')
      if (code === 'too_large') return setError('That file is over 5 MB. Please upload a smaller PDF.')
      if (code === 'consent_required') return setError('Turn on your profile consent before adding a résumé.')
      return setError(errorMessage(r))
    }
    onChange()
  }

  async function remove() {
    if (!window.confirm('Remove your résumé?')) return
    setBusy(true)
    const r = await removeMyResume()
    setBusy(false)
    if (!r.ok && r.status !== 404) return setError(errorMessage(r))
    setError('') // spec 0010 AC-8: an old message never outlives a success
    onChange()
  }

  return (
    <Section title="Resume" description="Optional. One PDF, up to 5 MB. Recruiters see it only for opportunities you apply to.">
      {!hasProfile ? (
        <p className="text-sm text-fg/55">Save your profile above to unlock resume upload.</p>
      ) : resume ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-fg/[0.06] text-fg/60"><Icon name="file" className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            {/* Uploads from before names were kept have none. */}
            <p className="truncate text-sm font-medium" title={resume.fileName || undefined}>{resume.fileName || 'Résumé (PDF)'}</p>
            <p className="text-xs text-fg/50">{size(resume.sizeBytes)} · added {formatDate(resume.uploadedAt)}</p>
          </div>
          <a href={MY_RESUME_URL} className={BTN_GHOST}><Icon name="download" /> View</a>
          <button type="button" className={BTN_GHOST} onClick={() => input.current?.click()} disabled={busy}>Replace</button>
          <button type="button" className="text-sm text-fg/55 underline underline-offset-2 hover:text-fg" onClick={remove} disabled={busy}>Remove</button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-fg/15 px-6 py-8 text-center transition hover:border-fg/30 disabled:opacity-60"
        >
          <Icon name="upload" className="h-6 w-6 text-accent-orange-fg" />
          <span className="mt-2 text-sm font-medium">{busy ? 'Uploading…' : 'Add your résumé (PDF)'}</span>
        </button>
      )}
      <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Résumé PDF" onChange={(e) => pick(e.target.files?.[0])} />
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </Section>
  )
}
