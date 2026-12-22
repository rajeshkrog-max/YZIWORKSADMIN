// Recruiters: the applications made with a CV from the Work page (spec 0019).
import { useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, CARD, EmptyState, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { errorMessage } from '../services/marketplaceApi'
import { hrFeedApplicationCvUrl, listHrFeedApplications } from '../services/feedJobsService'

function Page() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listHrFeedApplications().then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [])
  return (
    <>
      <PageHeader title="Work page applications" subtitle="People who applied with a CV from the Work page. Screen them here and forward the ones who fit to the employer yourself: nothing is sent on automatically. Opening a CV is logged." />
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <div className="mt-6"><EmptyState icon="users" title="No applications yet">They appear here as people apply.</EmptyState></div>}
      {items?.length > 0 && (
        <ul className="mt-6 grid gap-3">
          {items.map((a) => (
            <li key={a.id} className={`${CARD} flex flex-wrap items-center justify-between gap-3 p-4`}>
              <div className="min-w-0">
                <p className="font-semibold">{a.name}</p>
                <p className="mt-0.5 text-sm text-fg/65">{a.jobTitle}</p>
                <p className="mt-1 text-xs text-fg/50">
                  <a className="underline-offset-2 hover:underline" href={`mailto:${a.email}`}>{a.email}</a>
                  {a.phone ? ` · ${a.phone}` : ''} · {new Date(a.appliedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              </div>
              {a.hasCv ? (
                <a href={hrFeedApplicationCvUrl(a.id)} className={BTN_GHOST}><Icon name="download" className="h-4 w-4" /> CV</a>
              ) : (
                <span className="text-xs text-fg/45">CV removed</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export default function HrWebApplications() {
  useEffect(() => {
    document.title = 'Work page applications · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate>{() => (<><HrTabs /><Page /></>)}</HrGate>
    </MpShell>
  )
}
