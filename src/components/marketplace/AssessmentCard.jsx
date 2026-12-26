import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge } from './ui'
import { getAssessment } from '../../services/assessmentService'

/** The quick check on My Work and on the business page. Shows nothing if the person cannot take it. */
export default function AssessmentCard({ kind = 'candidate' }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    getAssessment(kind).then((r) => r.ok && setData(r.data))
  }, [kind])
  if (!data) return null
  const latest = data.attempts[0]
  const to = kind === 'employer' ? '/business/assessment' : '/assessment'
  return (
    <section className={`${CARD} p-5 sm:p-6`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{data.title}</h2>
        {latest && <Badge tone="ok">{latest.score} / 100</Badge>}
      </div>
      <p className="mt-2 text-sm text-fg/60">{latest ? 'See your tips, or try again to improve your score.' : data.intro}</p>
      <Link to={to} className={`${latest ? BTN_GHOST : BTN_PRIMARY} mt-4`}>{latest ? 'See my result' : 'Start (2 minutes)'}</Link>
    </section>
  )
}
