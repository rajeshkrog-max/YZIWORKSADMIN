import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import { BTN_GHOST, BTN_PRIMARY, CARD, EmptyState, Field, INPUT, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { formatDate } from '../components/marketplace/format'
import { useMe } from '../components/marketplace/useMe'
import { isBusinessOnly } from '../components/marketplace/menuRules'
import { getAssessment, sendAssessment } from '../services/assessmentService'
import { errorMessage } from '../services/marketplaceApi'
import { ANSWER_MAX, ANSWER_MIN } from '../../netlify/lib/marketplace/assessment.js'
import { findContact } from '../../netlify/lib/fields/contact.js'
import { usePageSeo } from '../hooks/usePageSeo'
import { privatePageSeo } from '../config/seo'

const EMPLOYER_ASSESSMENT_SEO = privatePageSeo('Hiring readiness check', '/business/assessment')
const CANDIDATE_ASSESSMENT_SEO = privatePageSeo('Work readiness check', '/assessment')

function Result({ attempt, heading }) {
  return (
    <section className={`${CARD} p-5 sm:p-6`} aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{heading}</h2>
        <span className="text-xs text-fg/50">{formatDate(attempt.createdAt)}</span>
      </div>
      <p className="mt-3 text-4xl font-bold tracking-tight">{attempt.score}<span className="text-base font-medium text-fg/45"> / 100</span></p>
      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-fg/75">
        {attempt.tips.map((tip) => <li key={tip}>{tip}</li>)}
      </ul>
    </section>
  )
}

/** kind 'candidate' lives at /assessment, kind 'employer' at /business/assessment. */
export default function Assessment({ kind = 'candidate' }) {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [blocked, setBlocked] = useState(null)
  const [answers, setAnswers] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [badField, setBadField] = useState(-1)
  const [busy, setBusy] = useState(false)
  const back = kind === 'employer' ? { to: '/business', label: 'Back to my business' } : { to: '/dashboard', label: 'Back to Dashboard' }
  const path = kind === 'employer' ? '/business/assessment' : '/assessment'

  usePageSeo(kind === 'employer' ? EMPLOYER_ASSESSMENT_SEO : CANDIDATE_ASSESSMENT_SEO)
  useEffect(() => {
    if (!loading && !me) navigate(`/signin?next=${encodeURIComponent(path)}`, { replace: true })
    else if (kind === 'candidate' && isBusinessOnly(me)) navigate('/business', { replace: true })
  }, [loading, me, navigate, path, kind])
  const userId = me?.id ?? me?.email
  useEffect(() => {
    if (!userId) return
    getAssessment(kind).then((r) => {
      if (!r.ok) return setBlocked(r)
      setData(r.data)
      setAnswers(r.data.items.map((i) => (i.type === 'choice' ? null : '')))
    })
  }, [kind, userId])

  async function submit(e) {
    e.preventDefault()
    setError('')
    const short = data.items.findIndex((item, i) => (item.type === 'choice' ? answers[i] === null : String(answers[i] ?? '').trim().length < ANSWER_MIN))
    setBadField(short)
    if (short >= 0) {
      return setError(data.items[short].type === 'choice' ? `Pick an answer for question ${short + 1}.` : `Answer ${short + 1} needs at least ${ANSWER_MIN} characters.`)
    }
    // Spec 0020 (AC-9): written answers hold no phone number, email address or link.
    const withContact = data.items.findIndex((item, i) => item.type !== 'choice' && findContact(answers[i]))
    if (withContact >= 0) {
      setBadField(withContact)
      return setError(`Answer ${withContact + 1}: please remove the ${findContact(answers[withContact])}.`)
    }
    setBusy(true)
    const r = await sendAssessment(kind, answers)
    setBusy(false)
    // The typed answers stay on screen when anything goes wrong.
    if (!r.ok) return setError(r.data?.error === 'attempt_in_progress' ? 'Your last answers are still being scored. Give it a minute, then reload.' : errorMessage(r))
    setResult(r.data.attempt)
    setData((d) => ({ ...d, usage: r.data.usage, attempts: [r.data.attempt, ...d.attempts] }))
    setAnswers(data.items.map((i) => (i.type === 'choice' ? null : '')))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (!me || (!data && !blocked)) return <MpShell><Spinner /></MpShell>

  if (blocked) {
    const reason = blocked.data?.error
    return (
      <MpShell>
        {reason === 'consent_required' ? (
          <EmptyState icon="shield" title="Finish your profile first" action={<Link to="/profile" className={BTN_PRIMARY}>Go to my profile</Link>}>
            We need your permission to use your profile before we can score your answers.
          </EmptyState>
        ) : reason === 'employer_not_approved' ? (
          <EmptyState icon="shield" title="Your business is not approved yet" action={<Link to="/business" className={BTN_PRIMARY}>See my business</Link>}>
            You can take this check once we have approved your business.
          </EmptyState>
        ) : (
          <Notice tone="error">{errorMessage(blocked)}</Notice>
        )}
      </MpShell>
    )
  }

  const past = result ? data.attempts.slice(1) : data.attempts

  return (
    <MpShell>
      <PageHeader title={data.title} subtitle={data.intro} actions={<Link to={back.to} className={BTN_GHOST}>{back.label}</Link>} />
      <div className="mt-8 max-w-3xl space-y-6">
        {result && <Result attempt={result} heading="Your score" />}
        {data.usage.left === 0 ? (
          <Notice tone="info">
            You have used all {data.usage.max} tries for now. You can try again on {formatDate(data.usage.nextAt)}.
          </Notice>
        ) : result ? (
          <button type="button" className={BTN_GHOST} onClick={() => setResult(null)}>Try again ({data.usage.left} left)</button>
        ) : (
          <form onSubmit={submit} className={`${CARD} space-y-6 p-5 sm:p-6`} noValidate>
            <Notice tone="info">
              {kind === 'employer' ? 'Your written answer is read by AI; the choices are scored by rule.' : 'Your answers are read by AI to give you a score.'} Do not type phone numbers, ID numbers or anything private.
              You have {data.usage.max} tries every {data.usage.windowDays} days. {data.usage.left} {data.usage.left === 1 ? 'is' : 'are'} remaining.
              {data.usage.returnsAt ? ` You get one back on ${formatDate(data.usage.returnsAt)}.` : ''}
            </Notice>
            {data.items.map((item, i) => (item.type === 'choice' ? (
              <fieldset key={item.text} className="space-y-2" aria-invalid={badField === i}>
                <legend className={`text-sm font-medium ${badField === i ? 'text-red-400' : ''}`}>{`${i + 1}. ${item.text}`}</legend>
                {item.options.map((option, j) => (
                  <label key={option} className={`${CARD} flex cursor-pointer items-start gap-3 px-3 py-2 text-sm ${answers[i] === j ? 'border-yzi-orange/60' : ''}`}>
                    <input
                      type="radio"
                      name={`answer-${i}`}
                      className="mt-1"
                      checked={answers[i] === j}
                      disabled={busy}
                      onChange={() => setAnswers((all) => all.map((a, k) => (k === i ? j : a)))}
                    />
                    <span>{option}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <Field key={item.text} label={`${i + 1}. ${item.text}`} htmlFor={`answer-${i}`} hint={`${answers[i]?.length ?? 0} / ${ANSWER_MAX}`}>
                <textarea
                  id={`answer-${i}`}
                  className={`${INPUT} min-h-24 ${badField === i ? 'border-red-500/70' : ''}`}
                  maxLength={ANSWER_MAX}
                  aria-invalid={badField === i}
                  value={answers[i] ?? ''}
                  disabled={busy}
                  onChange={(e) => setAnswers((all) => all.map((a, j) => (j === i ? e.target.value : a)))}
                />
              </Field>
            )))}
            {error && <Notice tone="error">{error}</Notice>}
            <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Scoring your answers…' : 'Get my score'}</button>
          </form>
        )}
        {past.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Your earlier scores</h2>
            {past.map((a) => <Result key={a.id} attempt={a} heading="Score" />)}
          </section>
        )}
      </div>
    </MpShell>
  )
}
