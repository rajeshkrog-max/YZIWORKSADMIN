import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BTN_PRIMARY, CARD, Badge, EmptyState, Notice, Spinner } from './ui'
import { formatDate } from './format'
import { listMyRequirements } from '../../services/businessService'
import { errorMessage } from '../../services/marketplaceApi'

const REQUIREMENT_STATUS = {
  submitted: ['warn', 'With our team'],
  draft: ['info', 'Accepted, being prepared'],
  open: ['ok', 'Live on Find Work'],
  paused: ['warn', 'Paused'],
  filled: ['brand', 'Filled'],
  closed: ['muted', 'Closed'],
  rejected: ['muted', 'Not taken'],
}

/** A business's own requirements, newest first, with the state each one is in. */
export default function RequirementsList() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listMyRequirements().then((r) => (r.ok ? setItems(r.data.items) : setError(errorMessage(r))))
  }, [])
  return (
    <section>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && (
        <EmptyState icon3d="requirements" title="No requirements yet" action={<Link to="/business/requirements/new" className={BTN_PRIMARY}>Send a requirement</Link>}>
          Tell us who you need. Our team reviews it and publishes it as an opportunity.
        </EmptyState>
      )}
      {items?.length > 0 && (
        <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
          {items.map((r) => {
            const [tone, label] = REQUIREMENT_STATUS[r.status] ?? ['neutral', r.status]
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{r.title}</p>
                  <p className="text-xs text-fg/50">Sent {formatDate(r.createdAt)}{r.status === 'rejected' && r.statusReason ? ` · ${r.statusReason}` : ''}</p>
                </div>
                <Badge tone={tone}>{label}</Badge>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
