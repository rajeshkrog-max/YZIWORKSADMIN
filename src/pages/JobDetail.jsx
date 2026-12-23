import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import { BTN_GHOST, BTN_PRIMARY, BTN_TEXT, CARD, Badge, CompanyAvatar, EmptyState, Field, INPUT, Notice, Skeleton } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { EXPIRED_LABEL, applyByLabel, daysLeft, formatDate, formatPay, jobPath, postedLabel, workModeLabel } from '../components/marketplace/format'
import { useMe } from '../components/marketplace/useMe'
import { applyToJob, getJob } from '../services/jobsService'
import { getMe } from '../services/marketplaceAuthService'
import { errorMessage } from '../services/marketplaceApi'
import { useJobSeo } from '../components/marketplace/useJobSeo'
import { applyForm } from '../../netlify/lib/fields/forms.js'
import { formErrors } from '../../netlify/lib/fields/parseForm.js'

const MASK = '********'

function Fact({ icon, label, value, extra }) {
  if (!value) return null
  return (
    <div className="flex items-start gap-3 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-fg/[0.05] text-fg/50">
        <Icon name={icon} className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-fg/50">{label}</dt>
        <dd className="mt-0.5 text-sm font-medium text-fg/90">{value}</dd>
        {extra}
      </div>
    </div>
  )
}

function TextBlock({ title, text }) {
  if (!text) return null
  return (
    <section className="border-t border-fg/[0.07] pt-7 first:border-0 first:pt-0">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-3 whitespace-pre-line text-[15px] leading-7 text-fg/75">{text}</p>
    </section>
  )
}

/** The apply form: the profile already holds the details (spec 0008 AC-13), so only a note is asked. */
function ApplyForm({ job, me, onApplied, onCancel, onProfileNeeded }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setError('')
    // Spec 0020 (AC-9): the note holds no phone number, email or link (the profile carries contact details).
    const problem = formErrors(applyForm, { note }).note
    if (problem) return setError(problem)
    setBusy(true)
    const r = await applyToJob(job.ref, { note: note.trim() || undefined })
    setBusy(false)
    if (r.ok || r.status === 409) {
      await getMe({ fresh: true })
      return onApplied()
    }
    const code = r.data?.error
    if (code === 'profile_required') return onProfileNeeded()
    if (code === 'age_rule') return setError(r.data.message)
    if (code === 'not_open') return setError(EXPIRED_LABEL)
    setError(errorMessage(r))
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <h2 className="text-base font-semibold">Apply for this job</h2>
        <p className="mt-1 text-xs text-fg/50">
          With your profile, as {me.email || me.name}. <Link to="/profile" className="underline underline-offset-2">Edit profile</Link>
        </p>
      </div>
      <Field label="A note for YZI" optional hint="Anything that helps, for example when you can start." htmlFor="apply-note">
        <textarea id="apply-note" className={`${INPUT} min-h-24 resize-y`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" className={`${BTN_PRIMARY} w-full py-3`} disabled={busy}>
        {busy ? 'Sending…' : 'Send application'}
      </button>
      <button type="button" onClick={onCancel} className={`${BTN_TEXT} w-full justify-center`}>Cancel</button>
    </form>
  )
}

function ShareButton() {
  const [copied, setCopied] = useState(false)
  async function share() {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ url, title: document.title })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
    } catch {
      // The person closed the share sheet; nothing to do.
    }
  }
  return (
    <button type="button" onClick={share} className={BTN_GHOST}>
      <Icon name={copied ? 'check' : 'link'} className="h-4 w-4" />
      {copied ? 'Link copied' : 'Share'}
    </button>
  )
}

function DetailSkeleton() {
  return (
    <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_360px]" aria-hidden="true">
      <div className={`${CARD} p-6 sm:p-8`}>
        <div className="flex gap-4">
          <Skeleton className="h-14 w-14 rounded-2xl" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-8 w-2/3" />
          </div>
        </div>
        <div className="mt-10 space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      </div>
      <div className={`${CARD} h-64 p-6`}>
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="mt-6 h-11 w-full rounded-full" />
      </div>
    </div>
  )
}

export default function JobDetail() {
  const { refSlug } = useParams()
  const navigate = useNavigate()
  const { me, loading: meLoading } = useMe()
  // The answer is kept with the request it belongs to, so a new job or a sign in shows "loading" until its own answer comes.
  const key = `${refSlug}|${me?.id ?? ''}`
  const [loaded, setLoaded] = useState({ key: null, state: 'loading', job: null, error: '' })
  const [applying, setApplying] = useState(false)
  const state = loaded.key === key ? loaded.state : 'loading'
  const job = loaded.key === key ? loaded.job : null
  const error = loaded.error
  const setJob = (j) => setLoaded((l) => ({ ...l, job: j }))
  useJobSeo(job)

  useEffect(() => {
    let alive = true
    getJob(refSlug).then((r) => {
      if (!alive) return
      if (r.status === 404) return setLoaded({ key, state: 'missing', job: null, error: '' })
      if (!r.ok) return setLoaded({ key, state: 'error', job: null, error: errorMessage(r, "We couldn't load this job. Please try again.") })
      const j = r.data.job
      setLoaded({ key, state: 'ready', job: j, error: '' })
      // The ref decides; keep the address readable and right.
      if (`${j.ref}-${j.slug}` !== refSlug) navigate(jobPath(j), { replace: true })
    })
    return () => {
      alive = false
    }
  }, [refSlug, key, navigate])

  const toProfile = () => navigate(`/profile?next=${encodeURIComponent(jobPath(job))}`)
  function onApplyClick() {
    if (!me) return navigate(`/signin?next=${encodeURIComponent(jobPath(job))}`)
    // Spec 0008 AC-13: a profile that is not ready is finished first, then the person comes back here.
    if (!me.profileReady) return toProfile()
    setApplying(true)
    // On a phone the form sits under the description; bring it into view.
    requestAnimationFrame(() => document.getElementById('apply-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const pay = job && formatPay(job.pay)
  const left = job && daysLeft(job.applyBy)

  return (
    <MpShell>
      <Link to="/work" className={BTN_TEXT}>
        <Icon name="arrowLeft" className="h-4 w-4" /> All jobs
      </Link>
      {state === 'loading' && <DetailSkeleton />}
      {state === 'missing' && (
        <div className="mt-8">
          <EmptyState icon="search" title="Job not found" action={<Link to="/work" className={BTN_PRIMARY}>See open jobs</Link>}>
            This job may have been taken down. Have a look at the other jobs.
          </EmptyState>
        </div>
      )}
      {state === 'error' && <div className="mt-8"><Notice tone="error">{error}</Notice></div>}
      {state === 'ready' && job && (
        <article className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_360px] lg:gap-8">
          <div className={`${CARD} overflow-hidden ${job.expired ? 'opacity-60 grayscale' : ''}`}>
            <header className="relative border-b border-fg/[0.07] p-6 sm:p-8">
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-yzi-orange/[0.08] to-transparent" />
              <div className="relative flex items-start gap-4 sm:gap-5">
                <CompanyAvatar name={job.company} size="lg" />
                <div className="min-w-0">
                  <p className="text-sm text-fg/60">
                    {job.company === MASK ? <span className="tracking-[0.2em] text-fg/50">{MASK}</span> : job.company}
                  </p>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-[32px] sm:leading-tight">{job.title}</h1>
                </div>
              </div>
              {job.expired && <p className="relative mt-5 text-base font-medium text-fg/80">{EXPIRED_LABEL}</p>}
              <div className="relative mt-5 flex flex-wrap gap-2">
                {job.engagementType?.label && <Badge icon="briefcase">{job.engagementType.label}</Badge>}
                {job.city && <Badge icon="pin">{job.city}</Badge>}
                {workModeLabel(job.workMode) && <Badge>{workModeLabel(job.workMode)}</Badge>}
                {job.openings > 1 && <Badge icon="users">{job.openings} openings</Badge>}
                {postedLabel(job.publishedAt) && <span className="self-center text-xs text-fg/45">{postedLabel(job.publishedAt)}</span>}
              </div>
            </header>
            <div className="space-y-7 p-6 sm:p-8">
              <TextBlock title="About the job" text={job.description} />
              <TextBlock title="What you will do" text={job.responsibilities} />
              <TextBlock title="What you need" text={job.qualifications} />
              <TextBlock title="Hours" text={job.workHours} />
              <TextBlock title="Perks" text={job.perks} />
              {job.skills?.length > 0 && (
                <section className="border-t border-fg/[0.07] pt-7">
                  <h2 className="text-lg font-semibold">Skills</h2>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {job.skills.map((s) => (
                      <li key={s} className="rounded-full border border-fg/12 bg-fg/[0.03] px-3 py-1 text-sm text-fg/80">{s}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-[calc(3rem+4rem+1.5rem)]">
            <div id="apply-panel" className={`${CARD} scroll-mt-32 p-5 sm:p-6 ${job.expired ? 'opacity-60 grayscale' : ''}`}>
              {applying && me && !job.expired && !job.applied ? (
                <ApplyForm job={job} me={me} onApplied={() => setJob({ ...job, applied: true })} onCancel={() => setApplying(false)} onProfileNeeded={toProfile} />
              ) : (
                <>
                  <p className="text-xs text-fg/50">Pay</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight">{pay || <span className="text-lg font-medium text-fg/55">Not listed</span>}</p>
                  <dl className="mt-3 divide-y divide-fg/[0.07] border-y border-fg/[0.07]">
                    <Fact
                      icon="calendar"
                      label="Apply by"
                      value={formatDate(job.applyBy)}
                      extra={!job.expired && left != null && left <= 7 && <Badge tone={left <= 3 ? 'warn' : 'neutral'} className="mt-1.5">{applyByLabel(job.applyBy)}</Badge>}
                    />
                    <Fact icon="clock" label="Starts" value={formatDate(job.startDate)} />
                    <Fact icon="hourglass" label="Duration" value={job.durationValue ? `${job.durationValue} ${job.durationUnit}${job.durationValue > 1 ? 's' : ''}` : ''} />
                    <Fact icon="sparkles" label="Experience" value={job.experienceMinYears ? `${job.experienceMinYears}+ years` : ''} />
                  </dl>
                  <div className="mt-5">
                    {job.expired ? (
                      <button type="button" className={`${BTN_PRIMARY} w-full py-3`} disabled aria-disabled="true">
                        Apply
                      </button>
                    ) : job.applied ? (
                      <Notice tone="ok">You've applied. YZI will be in touch.</Notice>
                    ) : (
                      <>
                        <button type="button" className={`${BTN_PRIMARY} w-full py-3`} onClick={onApplyClick} disabled={meLoading}>
                          {me ? 'Apply now' : 'Sign in to apply'}
                        </button>
                        <p className="mt-3 text-center text-xs text-fg/50">
                          {!me ? 'With Google or WhatsApp. You come straight back here.' : me.profileReady ? 'It takes a minute.' : 'First a one minute profile, then straight back here.'}
                        </p>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
            {!job.expired && (
              <div className="flex items-center justify-between gap-3 px-1">
                {job.company === MASK && !me ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-fg/50"><Icon name="lock" className="h-3.5 w-3.5" /> Sign in to see the company</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-fg/50"><Icon name="shield" className="h-3.5 w-3.5" /> Posted by YZI Works</span>
                )}
                <ShareButton />
              </div>
            )}
          </aside>
          {!job.expired && !job.applied && !applying && (
            <div className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-4 border-t border-fg/10 bg-pure/90 px-5 py-3 backdrop-blur-md lg:hidden">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{pay || job.title}</p>
                {applyByLabel(job.applyBy) && <p className="text-xs text-fg/50">{applyByLabel(job.applyBy)}</p>}
              </div>
              <button type="button" className={BTN_PRIMARY} onClick={onApplyClick} disabled={meLoading}>
                {me ? 'Apply now' : 'Sign in to apply'}
              </button>
            </div>
          )}
        </article>
      )}
    </MpShell>
  )
}
