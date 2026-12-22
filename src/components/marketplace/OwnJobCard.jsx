// A job from a business working with YZI Works (opens its own page, where the person applies). Shown in the one Work list.
import { Link } from 'react-router-dom'
import { CARD, Badge, CompanyAvatar, Meta } from './ui'
import Icon from './icons'
import { EXPIRED_LABEL, applyByLabel, daysLeft, formatPay, jobPath, postedLabel, workModeLabel } from './format'

export const MASK = '********'

function CompanyLine({ company }) {
  if (company === MASK) {
    return (
      <span className="inline-flex items-center gap-1.5 text-fg/50" title="Sign in to see the company">
        <span className="tracking-[0.2em]">{MASK}</span>
      </span>
    )
  }
  return <span className="truncate">{company}</span>
}

/** One job. A live job is a link; an expired one is greyed, not a link and not focusable (AC-15). */
export function JobCard({ job, index = 0 }) {
  const pay = formatPay(job.pay)
  const where = [job.city, workModeLabel(job.workMode)].filter(Boolean).join(' · ')
  const closing = !job.expired && applyByLabel(job.applyBy)
  const urgent = !job.expired && daysLeft(job.applyBy) != null && daysLeft(job.applyBy) <= 3
  const body = (
    <>
      <div className="flex items-start gap-4">
        <CompanyAvatar name={job.company} />
        <div className="min-w-0 flex-1">
          <p className="flex text-sm text-fg/60"><CompanyLine company={job.company} /></p>
          <h3 className="mt-0.5 text-lg font-semibold leading-snug text-fg">{job.title}</h3>
        </div>
        {!job.expired && (
          <Icon name="arrowRight" className="mt-1 h-5 w-5 text-fg/25 transition group-hover:translate-x-0.5 group-hover:text-accent-orange-fg" />
        )}
      </div>
      {job.matchReason && <p className="mt-3 text-xs font-medium text-accent-orange-fg">{job.matchReason}</p>}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        <Meta icon="briefcase">{job.engagementType?.label}</Meta>
        <Meta icon="pin">{where}</Meta>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-fg/[0.07] pt-4">
        {pay ? <span className="text-[15px] font-semibold text-fg">{pay}</span> : <span className="text-sm text-fg/45">Pay on request</span>}
        {job.expired ? (
          <span className="text-sm font-medium text-fg/70">{EXPIRED_LABEL}</span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            {closing && <Badge tone={urgent ? 'warn' : 'neutral'} icon="clock">{closing}</Badge>}
            {!closing && postedLabel(job.publishedAt) && <span className="text-xs text-fg/45">{postedLabel(job.publishedAt)}</span>}
          </span>
        )}
      </div>
    </>
  )
  if (job.expired) {
    return (
      <li style={{ '--i': Math.min(index, 9) }} className="motion-safe:animate-rise">
        <div aria-disabled="true" className={`${CARD} h-full select-none p-5 opacity-50 grayscale cursor-default`}>
          {body}
        </div>
      </li>
    )
  }
  return (
    <li style={{ '--i': Math.min(index, 9) }} className="motion-safe:animate-rise">
      <Link
        to={jobPath(job)}
        className={`${CARD} group block h-full p-5 transition duration-300 ease-out hover:-translate-y-1 hover:border-yzi-orange/40 hover:shadow-[0_22px_44px_-22px_rgba(255,94,0,0.38)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60`}
      >
        {body}
      </Link>
    </li>
  )
}
