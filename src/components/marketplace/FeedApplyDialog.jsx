// Apply for a job listed as YZI Works' own (spec 0019): a PDF CV goes to our recruiter. The person must be signed in (the page
// sends a guest to sign in first). Ends with the confirmation the owner worded.
import { useEffect, useRef, useState } from 'react'
import { BTN_GHOST, BTN_PRIMARY, Notice, Skeleton } from './ui'
import Icon from './icons'
import { errorMessage } from '../../services/marketplaceApi'
import { applyToFeedJob, getFeedJob } from '../../services/feedJobsService'

export const APPLIED_MESSAGE = 'Thanks for applying for this role. Our recruiter will get in touch for next steps if your profile matches.'
const MAX_BYTES = 5 * 1024 * 1024

export default function FeedApplyDialog({ id, onClose, onApplied }) {
  const [job, setJob] = useState(null)
  const [gone, setGone] = useState(false)
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const closeRef = useRef(null)

  useEffect(() => {
    let alive = true
    getFeedJob(id).then((r) => {
      if (!alive) return
      if (r.ok) setJob(r.data.job)
      else setGone(true)
    })
    return () => {
      alive = false
    }
  }, [id])
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const pick = (e) => {
    const f = e.target.files?.[0] ?? null
    setError('')
    if (f && !/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
      setFile(null)
      return setError('Please choose your CV as a PDF file.')
    }
    if (f && f.size > MAX_BYTES) {
      setFile(null)
      return setError('That file is over 5 MB. Please choose a smaller PDF.')
    }
    setFile(f)
  }
  const submit = async (e) => {
    e.preventDefault()
    if (!file || busy) return
    setBusy(true)
    setError('')
    const r = await applyToFeedJob(id, file)
    setBusy(false)
    if (!r.ok) return setError(errorMessage(r, "We couldn't send your application. Please try again."))
    setDone(true)
    onApplied?.(id)
  }

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px] motion-safe:animate-fade" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Apply for this job" className="w-full max-w-md rounded-2xl bg-pure p-6 shadow-2xl motion-safe:animate-rise sm:p-7">
        {done ? (
          <div className="text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-500/15 text-emerald-500"><Icon name="checkCircle" className="h-6 w-6" /></span>
            <p role="status" className="mt-4 text-[15px] leading-relaxed text-fg/85">{APPLIED_MESSAGE}</p>
            <button ref={closeRef} type="button" onClick={onClose} className={`${BTN_PRIMARY} mt-6`}>Done</button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <h2 className="text-xl font-bold">Apply for this role</h2>
            {!job && !gone && <Skeleton className="mt-3 h-5 w-3/4" />}
            {job && <p className="mt-1 text-[15px] text-fg/70">{job.title}</p>}
            {gone && <Notice tone="error" className="mt-3">This job is no longer listed.</Notice>}
            <label className="mt-5 block text-sm font-medium" htmlFor="feed-apply-cv">Your CV (PDF, up to 5 MB)</label>
            <input
              id="feed-apply-cv"
              type="file"
              accept="application/pdf,.pdf"
              onChange={pick}
              className="mt-2 block w-full cursor-pointer rounded-xl border border-dashed border-fg/25 bg-fg/[0.03] p-3 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-fg/10 file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
            <p className="mt-3 text-xs leading-relaxed text-fg/50">
              Applying shares your CV, name, email and phone number with our recruiter for this role.
            </p>
            {error && <Notice tone="error" className="mt-3">{error}</Notice>}
            <div className="mt-6 flex justify-end gap-2">
              <button ref={closeRef} type="button" onClick={onClose} className={BTN_GHOST}>Cancel</button>
              <button type="submit" disabled={!file || busy || gone} className={BTN_PRIMARY}>{busy ? 'Sending…' : 'Send application'}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
