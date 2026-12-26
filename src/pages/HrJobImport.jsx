import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Notice, PageHeader, Section } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { formatDate } from '../components/marketplace/format'
import { importJobsCsv, listImports } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { SheetError, xlsxFileToCsv } from '../utils/xlsxToCsv'
import { IMPORT_LIMITS, MANDATORY_HEADERS, OPTIONAL_HEADERS, importErrorMessage } from '../../netlify/lib/marketplace/jobImportRules.js'

const sizeLabel = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** The single message after an import (AC-8). */
function ResultMessage({ result }) {
  const { imported, failed, top, runId, warnings } = result
  return (
    <div role="status" className={`rounded-2xl border p-5 ${failed ? 'border-amber-500/30 bg-amber-500/[0.06]' : 'border-emerald-500/30 bg-emerald-500/[0.06]'}`}>
      <p className="flex items-center gap-2 text-base font-semibold">
        <Icon name={failed ? 'alert' : 'checkCircle'} className={`h-5 w-5 ${failed ? 'text-amber-400 light:text-amber-600' : 'text-emerald-400 light:text-emerald-600'}`} />
        {imported} {imported === 1 ? 'job' : 'jobs'} imported.{failed ? ` ${failed} ${failed === 1 ? 'row' : 'rows'} failed.` : ''}
      </p>
      {failed > 0 && (
        <>
          <ul className="mt-3 divide-y divide-fg/[0.07] rounded-xl border border-fg/10 bg-card/60 text-sm">
            {top.map((f) => (
              <li key={f.row} className="flex gap-3 px-3.5 py-2">
                <span className="w-16 shrink-0 tabular-nums text-fg/50">Row {f.row}</span>
                <span className="text-fg/85">{f.reason}</span>
              </li>
            ))}
          </ul>
          <Link to={`/recruitment/imports/${runId}`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent-orange-fg hover:underline underline-offset-4">
            See every failed row <Icon name="arrowRight" className="h-4 w-4" />
          </Link>
        </>
      )}
      {warnings?.map((w) => <p key={w} className="mt-2 text-sm text-fg/60">{w}</p>)}
      {imported > 0 && (
        <p className="mt-3 text-sm text-fg/60">
          New jobs start hidden. Switch Visible on in <Link to="/recruitment/jobs" className="underline underline-offset-4">Jobs</Link> when they are ready.
        </p>
      )}
    </div>
  )
}

function Importer() {
  const input = useRef(null)
  const [file, setFile] = useState(null)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [runs, setRuns] = useState([])

  const loadRuns = () => listImports().then((r) => r.ok && setRuns(r.data.items))
  useEffect(() => {
    loadRuns()
  }, [])

  const pick = (f) => {
    setError('')
    setResult(null)
    setFile(f ?? null)
  }
  const clearFile = () => {
    setFile(null)
    if (input.current) input.current.value = ''
  }

  async function upload(e) {
    e.preventDefault()
    setError('')
    setResult(null)
    if (!file) return setError('Choose a .csv or .xlsx file first.')
    const lower = file.name.toLowerCase()
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) return setError(importErrorMessage('file_type'))
    if (file.size > IMPORT_LIMITS.maxBytes) return setError(importErrorMessage('file_too_large'))
    setBusy(true)
    try {
      let bytes
      if (lower.endsWith('.xlsx')) {
        bytes = new TextEncoder().encode(await xlsxFileToCsv(file))
      } else {
        bytes = new Uint8Array(await file.arrayBuffer())
      }
      const r = await importJobsCsv({ csvBytes: bytes, fileName: file.name })
      if (!r.ok) return setError(r.status === 429 && r.data?.error === 'import_busy' ? importErrorMessage('import_busy') : errorMessage(r))
      setResult(r.data)
      clearFile()
      loadRuns()
    } catch (err) {
      setError(err instanceof SheetError ? err.message : 'The file could not be read. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Import jobs"
        subtitle={`Upload a CSV or Excel (.xlsx) file, up to 5 MB and ${IMPORT_LIMITS.maxRows.toLocaleString('en-IN')} jobs. Valid rows are saved even when other rows fail, and you get a list of every failed row.`}
        actions={
          <a href="/templates/jobs-import-template.csv" download className={BTN_GHOST}>
            <Icon name="download" /> Template
          </a>
        }
      />

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <form onSubmit={upload} className="space-y-4">
          <label
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(true)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDrag(false)
              pick(e.dataTransfer.files?.[0])
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition ${
              drag ? 'border-yzi-orange/70 bg-yzi-orange/[0.06]' : 'border-fg/15 bg-card hover:border-fg/30'
            } focus-within:border-yzi-orange/60`}
          >
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => pick(e.target.files?.[0])}
              className="sr-only"
              aria-label="Jobs file"
            />
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-yzi-orange/20 to-yzi-pink/15 text-accent-orange-fg">
              <Icon name="upload" className="h-6 w-6" />
            </span>
            <span className="mt-4 text-base font-semibold">Drop your file here, or <span className="text-accent-orange-fg underline underline-offset-4">browse</span></span>
            <span className="mt-1 text-sm text-fg/50">.csv or .xlsx · up to 5 MB</span>
          </label>

          {file && (
            <div className={`${CARD} flex items-center gap-3 p-3.5`}>
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-fg/[0.06] text-fg/60"><Icon name="file" className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="text-xs text-fg/50">{sizeLabel(file.size)}</p>
              </div>
              <button type="button" onClick={clearFile} disabled={busy} aria-label="Remove the file" className="grid h-8 w-8 place-items-center rounded-full text-fg/50 hover:bg-fg/[0.06] hover:text-fg">
                <Icon name="x" className="h-4 w-4" />
              </button>
            </div>
          )}

          <button type="submit" className={`${BTN_PRIMARY} w-full py-3 sm:w-auto sm:px-8`} disabled={busy || !file}>
            {busy ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" /> Importing…
              </>
            ) : (
              'Import jobs'
            )}
          </button>
          {error && <Notice tone="error">{error}</Notice>}
          {result && <ResultMessage result={result} />}
        </form>

        <Section title="How it works">
          <ol className="space-y-4 text-sm">
            {[
              ['Download the template', 'It has the main columns and two sample rows.'],
              ['Fill one job per row', 'Excel or Google Sheets both work.'],
              ['Upload it here', 'Good rows go in; failed rows are listed with the reason.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-fg/[0.07] text-xs font-semibold tabular-nums">{i + 1}</span>
                <span>
                  <span className="block font-medium text-fg/90">{t}</span>
                  <span className="text-fg/55">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <details className="mt-5 border-t border-fg/[0.07] pt-4 text-sm text-fg/65">
            <summary className="cursor-pointer font-medium text-fg/80 hover:text-fg">Columns</summary>
            <p className="mt-3"><span className="text-fg/85">Needed:</span> {MANDATORY_HEADERS.join(', ')}. City may be empty when work_mode is Remote.</p>
            <p className="mt-2"><span className="text-fg/85">Optional:</span> {OPTIONAL_HEADERS.join(', ')}.</p>
            <p className="mt-2">masked: Yes, No or empty (empty means Yes). Dates: YYYY-MM-DD or DD/MM/YYYY. Pay in whole rupees. Skills separated by ; or ,.</p>
          </details>
        </Section>
      </div>

      {runs.length > 0 && (
        <section className="mt-14">
          <h2 className="text-lg font-semibold">Recent imports</h2>
          <ul className={`${CARD} mt-4 divide-y divide-fg/[0.07]`}>
            {runs.map((run) => (
              <li key={run.id}>
                <Link to={`/recruitment/imports/${run.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-sm transition hover:bg-fg/[0.025]">
                  <Icon name="file" className="h-4 w-4 text-fg/40" />
                  <span className="min-w-0 flex-1 truncate font-medium">{run.fileName}</span>
                  <Badge tone="ok">{run.imported} imported</Badge>
                  {run.failed > 0 && <Badge tone="warn">{run.failed} failed</Badge>}
                  <span className="text-xs text-fg/50">
                    {formatDate(run.createdAt)}
                    {run.createdBy?.name ? ` · ${run.createdBy.name}` : ''}
                  </span>
                  <Icon name="chevronRight" className="h-4 w-4 text-fg/30" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

export default function HrJobImport() {
  useEffect(() => {
    document.title = 'Import jobs · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <Importer />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
