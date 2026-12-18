import { useEffect, useState } from 'react'
import { Badge, CARD } from './ui'
import { formatDate } from './format'
import { listMyEngagements } from '../../services/fulfilmentService'

const LABEL = { assigned: 'Assigned', accepted: 'Accepted', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' }
const TONE = { assigned: 'info', accepted: 'brand', in_progress: 'brand', completed: 'ok', cancelled: 'muted' }

/** The person's own placements (status and dates only). Shows nothing when there are none. */
export default function EngagementsCard({ title = 'Your placements' }) {
  const [items, setItems] = useState([])
  useEffect(() => {
    listMyEngagements().then((r) => r.ok && setItems(r.data.items))
  }, [])
  if (!items.length) return null
  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
        {items.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{e.opportunity?.title ?? e.opportunity?.company ?? 'Work'}</p>
              <p className="text-xs text-fg/50">{e.startDate ? `From ${formatDate(e.startDate)}` : 'Start date to be confirmed'}{e.endDate ? ` to ${formatDate(e.endDate)}` : ''}</p>
            </div>
            <Badge tone={TONE[e.status]}>{LABEL[e.status]}</Badge>
          </li>
        ))}
      </ul>
    </section>
  )
}
