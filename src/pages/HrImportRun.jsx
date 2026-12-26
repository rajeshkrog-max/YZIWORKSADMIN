import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_TEXT, CARD, EmptyState, Notice, PageHeader, Spinner, StatCard } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { formatDate } from '../components/marketplace/format'
import { getImport, importErrorsUrl } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'

function Run({ id }) {
  const [run, setRun] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    getImport(id).then((r) => (r.ok ? setRun(r.data.run) : setError(r.status === 404 ? 'Import not found.' : errorMessage(r))))
  }, [id])
  if (error) return <Notice tone="error">{error}</Notice>
  if (!run) return <Spinner />
  return (
    <>
      <Link to="/recruitment/import" className={BTN_TEXT}>
        <Icon name="arrowLeft" className="h-4 w-4" /> Import
      </Link>
      <div className="mt-4">
        <PageHeader
          title={<span className="break-all">{run.fileName}</span>}
          subtitle={`${formatDate(run.createdAt)}${run.createdBy?.name ? ` by ${run.createdBy.name}` : ''}`}
          actions={
            run.failed > 0 && (
              <a href={importErrorsUrl(run.id)} className={BTN_GHOST} download>
                <Icon name="download" /> Download failed rows (CSV)
              </a>
            )
          }
        />
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Rows in the file" value={run.rowCount} icon="file" />
        <StatCard label="Imported" value={run.imported} icon="checkCircle" tone="ok" />
        <StatCard label="Failed" value={run.failed} icon="alert" tone={run.failed ? 'warn' : 'muted'} />
      </div>
      {run.warnings?.map((w) => <Notice key={w} tone="warn" className="mt-4">{w}</Notice>)}
      {run.failed > 0 ? (
        <div className={`${CARD} mt-8 overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-fg/45">
              <tr className="border-b border-fg/10">
                <th scope="col" className="w-24 px-5 py-3 font-medium">Row</th>
                <th scope="col" className="px-4 py-3 font-medium">Why it failed</th>
              </tr>
            </thead>
            <tbody>
              {run.errors.map((e) => (
                <tr key={e.row} className="border-b border-fg/[0.06] last:border-0">
                  <td className="px-5 py-2.5 tabular-nums text-fg/60">{e.row}</td>
                  <td className="px-4 py-2.5">{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-8">
          <EmptyState icon="checkCircle" title="Every row was imported">
            Switch Visible on in Jobs when the new jobs are ready for candidates.
          </EmptyState>
        </div>
      )}
    </>
  )
}

export default function HrImportRun() {
  const { id } = useParams()
  useEffect(() => {
    document.title = 'Import log · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <Run id={id} />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
