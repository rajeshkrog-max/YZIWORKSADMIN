import { useEffect, useRef, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_PRIMARY, BTN_TEXT, CARD, INPUT, Notice, PageHeader } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { Editor } from './HrJobEdit'
import { draftFromJd } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { JD_ACCEPT } from '../../netlify/lib/marketplace/jdDraft.js'

const MAX = 10 * 1024 * 1024
const ERRORS = {
  unsupported_type: "We can't read that kind of file. Use a PDF, Word, Excel, PowerPoint, text file or a photo of the JD.",
  too_large: 'That file is too big. The limit is 10 MB (1 MB for text files, 20,000 characters for pasted text).',
  empty: 'That file is empty.',
}

/** Step 1 of intake (spec 0009 AC-1): a file or pasted text goes to the AI; step 2 is the job form. */
function Intake() {
  const input = useRef(null)
  const [mode, setMode] = useState('file')
  const [text, setText] = useState('')
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function send(payload, pastedText) {
    setError('')
    setBusy(true)
    const r = await draftFromJd(payload)
    setBusy(false)
    if (input.current) input.current.value = ''
    if (!r.ok) return setError(ERRORS[r.data?.error] ?? errorMessage(r))
    setResult({ ...r.data, pastedText })
  }
  const pick = (file) => {
    if (!file) return
    if (file.size > MAX) return setError(ERRORS.too_large)
    send({ file })
  }

  if (result) {
    return (
      <>
        <button type="button" className={BTN_TEXT} onClick={() => setResult(null)}>
          <Icon name="arrowLeft" className="h-4 w-4" /> Use another JD
        </button>
        <div className="mt-4">
          <Editor jobRef={null} intake={result} />
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Add a requirement from a JD"
        subtitle="Drop in the job description the client sent, in any common format. AI fills in the requirement form; you check it and save a draft."
      />
      <div className="mt-6 inline-flex rounded-full border border-fg/10 bg-fg/[0.03] p-1 text-sm">
        {[['file', 'Upload a file'], ['text', 'Paste the text']].map(([k, label]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded-full px-4 py-1.5 ${mode === k ? 'bg-card font-medium text-fg shadow-sm ring-1 ring-fg/10' : 'text-fg/60 hover:text-fg'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="mt-6 max-w-3xl">
        {mode === 'file' ? (
          <label
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(true)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDrag(false)
              if (!busy) pick(e.dataTransfer.files?.[0])
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-yzi-orange/60 has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-surface ${drag ? 'border-yzi-orange/70 bg-yzi-orange/[0.06]' : 'border-fg/15 bg-card hover:border-fg/30'} ${busy ? 'pointer-events-none opacity-70' : ''}`}
          >
            <input ref={input} type="file" accept={JD_ACCEPT} className="sr-only" aria-label="JD file" onChange={(e) => pick(e.target.files?.[0])} disabled={busy} />
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-yzi-orange/20 to-yzi-pink/15 text-accent-orange-fg">
              <Icon name={busy ? 'sparkles' : 'upload'} className={`h-6 w-6 ${busy ? 'animate-pulse' : ''}`} />
            </span>
            <span className="mt-4 text-base font-semibold">{busy ? 'Reading the JD…' : <>Drop the JD here, or <span className="text-accent-orange-fg underline underline-offset-4">browse</span></>}</span>
            <span className="mt-1 text-sm text-fg/50">{busy ? 'This usually takes 10 to 40 seconds.' : 'PDF, Word, Excel, PowerPoint, text or a photo · up to 10 MB'}</span>
          </label>
        ) : (
          <div className={`${CARD} space-y-3 p-4`}>
            <textarea aria-label="Job description text" className={`${INPUT} min-h-64 resize-y`} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} placeholder="Paste the job description here" disabled={busy} />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-fg/45">{text.length.toLocaleString('en-IN')} / 20,000</span>
              <button type="button" className={BTN_PRIMARY} disabled={busy || !text.trim()} onClick={() => send({ text }, text)}>
                {busy ? 'Reading…' : <><Icon name="sparkles" /> Fill the form</>}
              </button>
            </div>
          </div>
        )}
        {error && <Notice tone="error" className="mt-4">{error}</Notice>}
        <p className="mt-4 text-xs text-fg/45">The JD is stored with the requirement and read by AI. It is not kept by the AI provider. Nothing reaches candidates until you publish and switch Visible on.</p>
      </div>
    </>
  )
}

export default function HrIntake() {
  useEffect(() => {
    document.title = 'Add a requirement from a JD · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <Intake />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
