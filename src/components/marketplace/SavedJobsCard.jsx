import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BTN_GHOST, CARD, CompanyAvatar, EmptyState, Notice, Skeleton } from './ui'
import { postedLabel } from './format'
import { listSavedFeedJobs } from '../../services/feedJobsService'
import { errorMessage } from '../../services/marketplaceApi'

const SHOWN = 4

/** The Dashboard's Saved jobs: the jobs saved on Find Work (both tabs), newest save first. Each opens on the Work page. */
export default function SavedJobsCard() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listSavedFeedJobs().then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [])
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Saved jobs</h2>
        {items?.length > SHOWN && <Link to="/work?saved=1" className="text-sm font-medium text-accent-orange-fg hover:underline underline-offset-4">See all {items.length}</Link>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && !error && (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => <div key={i} className={`${CARD} p-5`}><Skeleton className="h-4 w-1/3" /><Skeleton className="mt-3 h-5 w-2/3" /></div>)}
        </div>
      )}
      {items && items.length === 0 && (
        <EmptyState icon="bookmark" title="Nothing saved yet" action={<Link to="/work" className={BTN_GHOST}>Find work</Link>}>
          Save a job on Find Work and it waits for you here.
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {items.slice(0, SHOWN).map((job) => (
            <li key={job.id}>
              <Link to={`/work?job=${encodeURIComponent(job.id)}`} className={`${CARD} group block h-full p-5 transition hover:-translate-y-0.5 hover:border-yzi-orange/40`}>
                <div className="flex items-start gap-3">
                  <CompanyAvatar name={job.company} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-fg/55">{job.company}</p>
                    <h3 className="font-semibold leading-snug">{job.title}</h3>
                  </div>
                </div>
                <p className="mt-3 text-sm text-fg/60">
                  {[job.salaryText, [job.locationText, job.remote ? 'Remote' : ''].filter(Boolean).join(' · '), postedLabel(job.postedAt)].filter(Boolean).join(' · ')}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
