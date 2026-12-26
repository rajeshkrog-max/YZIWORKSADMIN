// A job from a business working with YZI Works (opens its own page, where the person applies). Shown in the one Work list.
import { Link } from 'react-router-dom'
import { CARD, Badge, CompanyAvatar, Meta } from './ui'
import Icon from './icons'
import ShareButton from './ShareButton'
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
  const visibleCompany = job.company && job.company !== MASK ? job.company : ''
  const shareTitle = `${job.title}${visibleCompany ? ` at ${visibleCompany}` : ''} — YZI Works`
  const shareText = `Check out this opportunity: ${job.title}${visibleCompany ? ` at ${visibleCompany}` : ''} on YZI Works`
  const top = (
    <>
      <div className="flex items-start gap-4">
        <CompanyAvatar name={job.company} />
        <div className="min-w-0 flex-1">
          <p className="flex text-sm text-fg/60"><CompanyLine company={job.company} /></p>
          <h3 className="mt-0.5 text-lg font-semibold leading-snug text-fg transition-colors duration-200 group-hover:text-yzi-orange">{job.title}</h3>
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
    </>
  )
  const footer = (
    <div className="mt-4 flex items-center justify-between gap-3 border-t border-fg/[0.07] pt-3.5 sm:pt-4">
      <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0">
          {pay ? <span className="text-[15px] font-semibold text-fg">{pay}</span> : <span className="text-sm text-fg/45">Pay on request</span>}
        </div>
        {job.expired ? (
          <span className="mt-1 block text-sm font-medium text-fg/70 sm:mt-0">{EXPIRED_LABEL}</span>
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:mt-0">
            {closing && <Badge tone={urgent ? 'warn' : 'neutral'} icon="clock">{closing}</Badge>}
            {!closing && postedLabel(job.publishedAt) && <span className="text-xs text-fg/45">{postedLabel(job.publishedAt)}</span>}
          </div>
        )}
      </div>
      {!job.expired && (
        <div className="relative z-10 shrink-0">
          <ShareButton url={jobPath(job)} title={shareTitle} text={shareText} jobTitle={job.title} />
        </div>
      )}
    </div>
  )
  if (job.expired) {
    return (
      <li style={{ '--i': Math.min(index, 9) }} className="motion-safe:animate-rise">
        <div aria-disabled="true" className={`${CARD} flex h-full select-none flex-col p-4 sm:p-5 opacity-50 grayscale cursor-default`}>
          <div className="flex-1">{top}</div>
          {footer}
        </div>
      </li>
    )
  }
  return (
    <li style={{ '--i': Math.min(index, 9) }} className="relative motion-safe:animate-rise has-[[aria-expanded='true']]:z-30">
      <div className={`${CARD} group relative flex h-full flex-col p-4 sm:p-5 transition duration-300 ease-out hover:-translate-y-1 hover:border-yzi-orange/40 hover:shadow-[0_22px_44px_-22px_rgba(255,94,0,0.38)] has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-yzi-orange/60`}>
        <Link
          to={jobPath(job)}
          data-card-link=""
          className="flex flex-1 flex-col rounded-xl focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']"
        >
          {top}
        </Link>
        {footer}
      </div>
    </li>
  )
}
