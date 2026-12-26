import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import LinkGoogleCard from '../components/marketplace/LinkGoogleCard'
import MpShell from '../components/marketplace/MpShell'
import BackLink from '../components/BackLink'
import { BTN_GHOST, BTN_PRIMARY, Badge, Chip, Field, INPUT, Notice, PageHeader, SELECT, Section, Spinner, Switch } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { formatDate } from '../components/marketplace/format'
import { safeNext, useMe } from '../components/marketplace/useMe'
import { isBusinessOnly } from '../components/marketplace/menuRules'
import { getMyProfile, listPublicTags, saveMyProfile, setMyConsent } from '../services/profileService'
import { getMe } from '../services/marketplaceAuthService'
import { errorMessage } from '../services/marketplaceApi'
import { MISSING_LABELS, PAY_UNITS } from '../../netlify/lib/marketplace/profileRules.js'
import { PROFILE_CONSENT_TEXT, SHARE_CONSENT_TEXT } from '../../netlify/lib/marketplace/consentText.js'
import ResumeBlock from '../components/marketplace/ResumeBlock'
import LocationPicker from '../components/marketplace/LocationPicker'
import FieldError from '../components/forms/FieldError'
import { badClass, numberInput, useFieldForm } from '../components/forms/useFieldForm'
import { profileScreen } from '../../netlify/lib/fields/forms.js'
import { usePageSeo } from '../hooks/usePageSeo'
import { privatePageSeo } from '../config/seo'

const PROFILE_SEO = privatePageSeo('My profile', '/profile')
import { skillName } from '../../netlify/lib/fields/kinds.js'

const WORK_MODES = [
  ['on_site', 'On site'],
  ['hybrid', 'Hybrid'],
  ['remote', 'Remote only'],
  ['any', 'Any'],
]
const AVAILABILITY = [
  ['available_now', 'Available now'],
  ['available_from', 'Available from a date'],
  ['not_available', 'Not available right now'],
]
const FIELD_LABELS = {
  ...MISSING_LABELS,
  headline: 'Headline',
  about: 'About you',
  skills: 'Skills',
  availability: 'Availability',
  available_from: 'The date you are available from',
  hours_per_week: 'Hours per week (1 to 84)',
  expected_pay: 'Expected pay (amount and unit together)',
  version: 'Your profile changed in another tab',
  pin_code: 'PIN code (6 digits)',
  new_cities: 'The new city (2 to 40 letters, numbers, spaces, &, - or .)',
  new_skills: 'The new skills (2 to 40 letters, numbers, spaces, &, - or .)',
  new_tags: 'New skills (at most 5 in one save)',
}

// Server field codes → this page's keys, so a refused save shows under its field (spec 0020).
const CODE_TO_KEY = { name: 'name', birth_date: 'birthDate', headline: 'headline', about: 'about', available_from: 'availableFrom', hours_per_week: 'hoursPerWeek', expected_pay: 'expectedPay', city: 'newCity', pin_code: 'pinCode' }
const NUMBER_KEYS = new Set(['hoursPerWeek', 'expectedPay'])

/** The form's values from the server's profile answer. */
function formFrom(data) {
  const p = data.profile
  return {
    name: data.user.name ?? '',
    birthDate: data.user.birthDate ?? '',
    headline: p?.headline ?? '',
    about: p?.about ?? '',
    workMode: p?.workMode ?? '',
    pinCode: p?.pinCode ?? '',
    state: p?.city?.state ?? '',
    cityTagId: p?.city?.id ?? '',
    cityLabel: p?.city?.label ?? '',
    engagementTypeTagIds: (p?.engagementTypes ?? []).map((t) => t.id),
    skillTagIds: (p?.skills ?? []).map((t) => t.id),
    availability: p?.availability ?? 'available_now',
    availableFrom: p?.availableFrom ?? '',
    hoursPerWeek: p?.hoursPerWeek != null ? String(p.hoursPerWeek) : '',
    expectedPay: p?.expectedPayPaise != null ? String(p.expectedPayPaise / 100) : '',
    expectedPayUnit: p?.expectedPayUnit ?? '',
    consentProfile: false,
    consentShare: false,
    newCity: '', // spec 0010 AC-3: a city typed when it is not in the list
    newSkills: [],
  }
}

function bodyFrom(f, version) {
  const int = (v) => (String(v).trim() === '' ? null : Number(String(v).replace(/[,\s]/g, '')))
  const pay = int(f.expectedPay)
  return {
    ...(version ? { version } : {}),
    name: f.name,
    birthDate: f.birthDate || null,
    headline: f.headline,
    about: f.about,
    workMode: f.workMode || null,
    cityTagId: f.workMode === 'remote' ? f.cityTagId || null : f.cityTagId || null,
    pinCode: f.pinCode || null,
    engagementTypeTagIds: f.engagementTypeTagIds,
    skillTagIds: f.skillTagIds,
    availability: f.availability,
    availableFrom: f.availability === 'available_from' ? f.availableFrom : null,
    hoursPerWeek: int(f.hoursPerWeek),
    expectedPayPaise: pay == null ? null : Math.round(pay * 100),
    expectedPayUnit: f.expectedPayUnit || null,
    consentProfile: f.consentProfile,
    consentShare: f.consentShare,
    newSkills: f.newSkills,
  }
}

function hasCurrentConsent(data) {
  return (data.consents ?? []).some((c) => c.purpose === 'profile_processing' && c.current)
}

/** The Privacy block (AC-8): each consent with its date and a switch. */
function Privacy({ data, onChange }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const row = (purpose) => (data.consents ?? []).find((c) => c.purpose === purpose && c.current)
  async function flip(purpose, granted) {
    if (!granted && purpose === 'profile_processing' && !window.confirm('Turn this off? You will leave opportunity matching and cannot apply until you turn it on again. Your past applications stay.')) return
    setError('')
    setBusy(purpose)
    const r = await setMyConsent(purpose, granted)
    setBusy('')
    if (!r.ok) return setError(r.data?.error === 'consent_required' ? 'Turn on the first switch before sharing with employers.' : errorMessage(r))
    onChange(r.data)
  }
  const items = [
    ['profile_processing', PROFILE_CONSENT_TEXT, 'Required to match you with opportunities and to apply.'],
    ['share_with_employers', SHARE_CONSENT_TEXT, 'Optional. Only employers YZI matches you with.'],
  ]
  return (
    <Section title="Privacy" description="You can change these at any time. Turning a switch off takes effect at once.">
      <div className="space-y-5">
        {items.map(([purpose, text, hint]) => {
          const on = row(purpose)
          return (
            <div key={purpose} className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-medium">{text}</div>
                <div className="mt-0.5 text-xs text-fg/50">{on ? `On since ${formatDate(on.grantedAt)}` : hint}</div>
              </div>
              <Switch checked={Boolean(on)} label={text} disabled={busy === purpose} onChange={(v) => flip(purpose, v)} />
            </div>
          )
        })}
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      <p className="mt-5 text-xs text-fg/45">
        Read how YZI uses your profile in the <Link to="/terms" className="underline underline-offset-2">Terms</Link>.
      </p>
    </Section>
  )
}

function Editor() {
  const { me } = useMe()
  const [params] = useSearchParams()
  const next = params.get('next') ? safeNext(params.get('next')) : null
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [form, setForm] = useState(null)
  const [tags, setTags] = useState({ engagement_type: [], city: [], skill: [] })
  const [skillQ, setSkillQ] = useState('')
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState('')
  const [saved, setSaved] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  const initialForm = useMemo(() => (data ? formFrom(data) : null), [data])
  const fv = useFieldForm(profileScreen, initialForm)

  const load = () =>
    getMyProfile().then((r) => {
      if (!r.ok) return setError(errorMessage(r, "We couldn't load your profile. Please try again."))
      setData(r.data)
      setForm(formFrom(r.data))
      setStale(false)
    })
  // A résumé change must not throw away typed edits: refresh what the server knows, keep the form.
  const refreshKeepingEdits = () =>
    getMyProfile().then((r) => {
      if (!r.ok) return setError(errorMessage(r))
      setData(r.data)
    })
  const loadTags = () =>
    Promise.all(['engagement_type', 'city', 'skill'].map((k) => listPublicTags(k, { limit: k === 'city' ? 500 : 100 }))).then(([e, c, s]) =>
      setTags({ engagement_type: e.data?.items ?? [], city: c.data?.items ?? [], skill: s.data?.items ?? [] }),
    )
  usePageSeo(PROFILE_SEO)
  useEffect(() => {
    load()
    loadTags()
  }, [])

  const set = (k) => (e) => {
    setSaved('')
    let v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e
    if (NUMBER_KEYS.has(k)) v = numberInput(v) // AC-2: letters never get in, a decimal stays visible
    setForm((f) => {
      const next = { ...f, [k]: v }
      fv.change(k, v, next)
      return next
    })
  }
  const check = (k) => fv.blur(k, form)
  const toggle = (k, id) => {
    setSaved('')
    setForm((f) => ({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] }))
  }
  const needsConsent = data && !hasCurrentConsent(data)
  const skills = useMemo(() => {
    const q = skillQ.trim().toLowerCase()
    return tags.skill.filter((t) => form?.skillTagIds.includes(t.id) || !q || t.label.toLowerCase().includes(q))
  }, [tags.skill, skillQ, form?.skillTagIds])

  const newSkillName = skillQ.trim().replace(/\s+/g, ' ')
  const canAddSkill =
    skillName.safeParse(newSkillName).success &&
    !tags.skill.some((t) => t.label.toLowerCase() === newSkillName.toLowerCase()) &&
    !form?.newSkills.some((x) => x.toLowerCase() === newSkillName.toLowerCase()) &&
    (form?.newSkills.length ?? 0) < 5

  async function save(e) {
    e.preventDefault()
    setError('')
    setErrorField('')
    setSaved('')
    // Spec 0020 (AC-3): the field rules first, so focus moves to the first invalid field; then the consent box.
    // A hidden Available from date (another availability is chosen) is not sent, so it is not checked.
    const shown = form?.availability === 'available_from' ? form : { ...form, availableFrom: '' }
    if (!fv.checkAll(shown)) return setError('Please fix the fields marked in red.')
    if (needsConsent && !form.consentProfile) {
      setErrorField('consent')
      return setError('Please tick the box to let YZI use your profile. Without it we cannot match you with work.')
    }
    setBusy(true)
    const r = await saveMyProfile(bodyFrom(form, data.version))
    setBusy(false)
    if (r.ok) {
      setData(r.data)
      setForm(formFrom(r.data))
      loadTags()
      await getMe({ fresh: true })
      if (r.data.ready && next) return navigate(next, { replace: true })
      setSaved(r.data.ready ? 'Saved. Your profile is ready.' : 'Saved. A few things are still missing before you can apply.')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const code = r.data?.error
    if (r.status === 409) return setStale(true)
    if (code === 'age_rule') return setError(r.data.message)
    if (code === 'consent_required') return setError('Please tick the box to let YZI use your profile.')
    if (code === 'invalid') {
      setErrorField(r.data.field)
      if (fv.fromServer(r, CODE_TO_KEY)) return setError('Please fix the fields marked in red.')
      return setError(`Please check: ${FIELD_LABELS[r.data.field] ?? r.data.field}.`)
    }
    setError(errorMessage(r))
  }

  if (!form && !error) return <Spinner label="Loading your profile" />
  if (!form) return <Notice tone="error">{error}</Notice>

  const bad = (field, key) => (errorField === field ? 'border-red-500/60 focus:border-red-500/70 focus:ring-red-500/15' : key ? badClass(fv, key) : '')

  return (
    <>
      <BackLink to="/dashboard" label="Dashboard" className="mb-4 inline-block text-sm text-fg/60 hover:text-fg" />
      <PageHeader
        eyebrow="My profile"
        title={form.name ? `Hi ${form.name.split(' ')[0]}` : 'Your profile'}
        subtitle="One profile for every opportunity on YZI Works. It takes about a minute, and you can update it any time."
        actions={data.ready ? <Badge tone="ok" icon="checkCircle">Ready to apply</Badge> : <Badge tone="warn" icon="alert">Incomplete</Badge>}
      />
      {next && !data.ready && (
        <Notice tone="info" className="mt-6">Complete these details and we will take you straight back to the opportunity.</Notice>
      )}
      {!data.ready && data.missing.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-fg/65">
          <span>Still to complete:</span>
          {data.missing.map((m) => <Badge key={m} tone="neutral">{MISSING_LABELS[m]}</Badge>)}
        </div>
      )}
      {saved && <Notice tone="ok" className="mt-6">{saved}</Notice>}
      <LinkGoogleCard me={me} />
      {stale && (
        <Notice tone="warn" className="mt-6">
          Your profile changed in another tab or window.{' '}
          <button type="button" className="font-medium underline underline-offset-2" onClick={load}>Load the latest</button>
        </Notice>
      )}

      <form onSubmit={save} className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_340px]" noValidate>
        <div className="space-y-6">
          <Section title="About you">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="p-name">
                <input id="p-name" className={`${INPUT} ${bad('name', 'name')}`} value={form.name} onChange={set('name')} onBlur={check('name')} {...fv.props('name')} maxLength={120} autoComplete="name" />
                <FieldError fv={fv} name="name" />
              </Field>
              {data.user.birthDate ? (
                <div>
                  <span className="mb-1.5 block text-sm font-medium text-fg/85">Date of birth</span>
                  <p className="py-2.5 text-sm text-fg/75">{formatDate(data.user.birthDate)}</p>
                </div>
              ) : (
                <Field label="Date of birth" hint="You need to be 18 or over. This cannot be changed later." htmlFor="p-dob">
                  <input id="p-dob" type="date" className={`${INPUT} ${bad('birth_date', 'birthDate')}`} value={form.birthDate} onChange={set('birthDate')} onBlur={check('birthDate')} {...fv.props('birthDate')} max={new Date().toISOString().slice(0, 10)} />
                  <FieldError fv={fv} name="birthDate" />
                </Field>
              )}
              <div className="sm:col-span-2">
                <Field label="Headline" optional hint="One line, for example 'Retail cashier with 2 years in billing'." htmlFor="p-headline">
                  <input id="p-headline" className={`${INPUT} ${bad('headline', 'headline')}`} value={form.headline} onChange={set('headline')} onBlur={check('headline')} {...fv.props('headline')} maxLength={120} />
                  <FieldError fv={fv} name="headline" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="About you" optional htmlFor="p-about">
                  <textarea id="p-about" className={`${INPUT} min-h-24 resize-y ${bad('about', 'about')}`} value={form.about} onChange={set('about')} onBlur={check('about')} {...fv.props('about')} maxLength={2000} />
                  <FieldError fv={fv} name="about" />
                </Field>
              </div>
            </div>
          </Section>

          <Section title="Work you want" description="We use this to show you opportunities that fit.">
            <span className="mb-2 block text-sm font-medium text-fg/85">Kinds of work</span>
            <div className={`flex flex-wrap gap-2 rounded-xl ${errorField === 'engagement_type' ? 'ring-2 ring-red-500/40 p-2' : ''}`}>
              {tags.engagement_type.map((t) => (
                <Chip key={t.id} on={form.engagementTypeTagIds.includes(t.id)} onClick={() => toggle('engagementTypeTagIds', t.id)}>{t.label}</Chip>
              ))}
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="How you want to work" htmlFor="p-mode">
                <select id="p-mode" className={`${SELECT} ${bad('work_mode')}`} value={form.workMode} onChange={set('workMode')}>
                  <option value="">Choose…</option>
                  {WORK_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <LocationPicker
                  idPrefix="p-loc"
                  optional={form.workMode === 'remote'}
                  pinHint={form.workMode === 'remote' ? 'Not needed for remote only work.' : 'Fills your State and suggests a town.'}
                  invalidPin={Boolean(bad('pin_code', 'pinCode'))}
                  invalidCity={Boolean(bad('city')) || errorField === 'new_cities'}
                  errorPin={errorField === 'pin_code' ? fv.errors?.pinCode || 'Please check the PIN code' : ''}
                  value={{ pinCode: form.pinCode, state: form.state, cityTagId: form.cityTagId, cityLabel: form.cityLabel }}
                  onChange={({ pinCode, state, cityTagId, cityLabel }) => {
                    setSaved('')
                    setForm((f) => ({ ...f, pinCode, state, cityTagId, cityLabel, newCity: '' }))
                  }}
                />
              </div>
              <Field label="Availability" htmlFor="p-avail">
                <select id="p-avail" className={`${SELECT} ${bad('availability')}`} value={form.availability} onChange={set('availability')}>
                  {AVAILABILITY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              {form.availability === 'available_from' ? (
                <Field label="Available from" htmlFor="p-from">
                  <input id="p-from" type="date" className={`${INPUT} ${bad('available_from', 'availableFrom')}`} value={form.availableFrom} onChange={set('availableFrom')} onBlur={check('availableFrom')} {...fv.props('availableFrom')} />
                  <FieldError fv={fv} name="availableFrom" />
                </Field>
              ) : (
                <Field label="Hours per week" optional htmlFor="p-hours">
                  <input id="p-hours" inputMode="numeric" className={`${INPUT} ${bad('hours_per_week', 'hoursPerWeek')}`} value={form.hoursPerWeek} onChange={set('hoursPerWeek')} onBlur={check('hoursPerWeek')} {...fv.props('hoursPerWeek')} />
                  <FieldError fv={fv} name="hoursPerWeek" />
                </Field>
              )}
              <Field label="Expected pay (₹)" optional htmlFor="p-pay">
                <input id="p-pay" inputMode="numeric" className={`${INPUT} ${bad('expected_pay', 'expectedPay')}`} value={form.expectedPay} onChange={set('expectedPay')} onBlur={check('expectedPay')} {...fv.props('expectedPay')} />
                <FieldError fv={fv} name="expectedPay" />
              </Field>
              <Field label="Per" htmlFor="p-unit">
                <select id="p-unit" className={`${SELECT} ${bad('expected_pay')}`} value={form.expectedPayUnit} onChange={set('expectedPayUnit')}>
                  <option value="">Not applicable</option>
                  {PAY_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </Field>
            </div>
          </Section>

          <Section title="Skills" description="Pick what you are good at. Up to 30.">
            <label className="relative mb-3 block sm:max-w-xs">
              <span className="sr-only">Find a skill</span>
              <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/40" />
              <input type="search" className={`${INPUT} pl-10`} placeholder="Find a skill" maxLength={40} value={skillQ} onChange={(e) => setSkillQ(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              {skills.map((t) => (
                <Chip key={t.id} on={form.skillTagIds.includes(t.id)} onClick={() => toggle('skillTagIds', t.id)}>{t.label}</Chip>
              ))}
              {form.newSkills.map((name) => (
                <Chip key={`new-${name}`} on onClick={() => setForm((f) => ({ ...f, newSkills: f.newSkills.filter((x) => x !== name) }))}>
                  {name} (new)
                </Chip>
              ))}
              {/* Spec 0010 AC-3: a skill that is not suggested can be added (checked again on the server). */}
              {canAddSkill && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-fg/25 px-3 py-1.5 text-sm text-fg/80 hover:border-fg/45"
                  onClick={() => {
                    setSaved('')
                    setForm((f) => ({ ...f, newSkills: [...f.newSkills, skillQ.trim().replace(/\s+/g, ' ')] }))
                    setSkillQ('')
                  }}
                >
                  <Icon name="plus" className="h-4 w-4" /> Add "{skillQ.trim()}"
                </button>
              )}
              {skills.length === 0 && !canAddSkill && form.newSkills.length === 0 && <span className="text-sm text-fg/50">Type a skill to find it or add it.</span>}
            </div>
          </Section>

          <ResumeBlock hasProfile={Boolean(data.version)} resume={data.resume} onChange={refreshKeepingEdits} />
        </div>

        <aside className="space-y-4 lg:sticky lg:top-[calc(3rem+4rem+1.5rem)]">
          {needsConsent ? (
            <Section title="Your consent">
              <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${errorField === 'consent' ? 'border-red-500/50' : 'border-fg/10'} bg-fg/[0.03]`}>
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-yzi-orange" checked={form.consentProfile} onChange={set('consentProfile')} />
                <span><span className="font-medium">{PROFILE_CONSENT_TEXT}</span> <span className="text-fg/55">Required to apply.</span></span>
              </label>
              <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] p-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-yzi-orange" checked={form.consentShare} onChange={set('consentShare')} />
                <span>{SHARE_CONSENT_TEXT} <span className="text-fg/55">Optional.</span></span>
              </label>
              <p className="mt-3 text-xs text-fg/45">
                See the <Link to="/terms" className="underline underline-offset-2">Terms</Link>. You can change these any time in your profile.
              </p>
            </Section>
          ) : (
            <Privacy data={data} onChange={(d) => { setData(d); getMe({ fresh: true }) }} />
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex gap-3">
            <button type="submit" className={`${BTN_PRIMARY} flex-1 py-3`} disabled={busy}>
              {busy ? 'Saving…' : next ? 'Save and go back' : 'Save profile'}
            </button>
            {next && <Link to={next} className={`${BTN_GHOST} py-3`}>Back</Link>}
          </div>
        </aside>
      </form>
    </>
  )
}

export default function Profile() {
  const { me, loading } = useMe()
  const navigate = useNavigate()
  useEffect(() => {
    if (!loading && !me) navigate(`/signin?next=${encodeURIComponent('/profile' + window.location.search)}`, { replace: true })
    // A business account has no worker profile; its details live on the business page.
    else if (isBusinessOnly(me)) navigate('/business', { replace: true })
  }, [loading, me, navigate])
  return <MpShell>{me && !isBusinessOnly(me) ? <Editor /> : <Spinner />}</MpShell>
}
