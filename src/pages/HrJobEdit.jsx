import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, BTN_TEXT, CARD, Badge, Chip, EmptyState, Field, INPUT, Notice, PageHeader, SELECT, Section, Spinner, Switch } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import ApplicantCard from '../components/marketplace/ApplicantCard'
import EmployerPicker from '../components/marketplace/EmployerPicker'
import JobStatusBar from '../components/marketplace/JobStatusBar'
import JobHistory from '../components/marketplace/JobHistory'
import LocationPicker from '../components/marketplace/LocationPicker'
import { jdFileUrl } from '../services/hrJobsService'
import { createHrJob, getHrJob, listApplicants, listTags, updateHrJob } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { switchError } from '../components/marketplace/hrErrors'
import FieldError from '../components/forms/FieldError'
import { badClass, numberInput, useFieldForm } from '../components/forms/useFieldForm'
import { jobScreen } from '../../netlify/lib/fields/forms.js'
import { skillName } from '../../netlify/lib/fields/kinds.js'

const WORK_MODES = [
  ['on_site', 'On site'],
  ['remote', 'Remote'],
  ['hybrid', 'Hybrid'],
  ['any', 'Any'],
]
const PAY_UNITS = ['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift']
const DURATION_UNITS = ['day', 'week', 'month', 'year']
const MAX_NEW_SKILLS = 5 // the server refuses more in one save
const TOO_MANY_SKILLS = `You can add up to ${MAX_NEW_SKILLS} new skills in one save. Untick one first.`

const EMPTY = {
  title: '',
  companyName: '',
  description: '',
  responsibilities: '',
  qualifications: '',
  engagementTypeTagId: '',
  pinCode: '',
  state: '',
  cityTagId: '',
  cityLabel: '',
  skillTagIds: [],
  workMode: 'on_site',
  payMin: '',
  payMax: '',
  payUnit: '',
  payDisclosed: true,
  openings: '1',
  startDate: '',
  applyBy: '',
  durationValue: '',
  durationUnit: '',
  experienceMinYears: '',
  workHours: '',
  perks: '',
  active: true,
  visible: false,
  masked: true,
}

/** The form's values from an AI draft (spec 0009 AC-3, AC-4). Pay starts hidden; Visible stays off. */
function fromIntake(intake) {
  const d = intake.draft
  const m = intake.matches
  const rupees = (p) => (p == null ? '' : String(p / 100))
  return {
    ...EMPTY,
    title: d.title ?? '',
    description: d.description ?? '',
    responsibilities: d.responsibilities ?? '',
    qualifications: d.qualifications ?? '',
    engagementTypeTagId: m.typeTagId ?? '',
    pinCode: d.pinCode ?? '',
    state: m.cityState ?? '',
    cityTagId: m.cityTagId ?? '',
    cityLabel: m.cityLabel ?? '',
    skillTagIds: m.skillTagIds ?? [],
    workMode: d.workMode ?? 'on_site',
    payMin: rupees(d.payMinPaise),
    payMax: rupees(d.payMaxPaise),
    payUnit: d.payUnit ?? '',
    payDisclosed: false,
    openings: String(d.openings ?? 1),
    startDate: d.startDate ?? '',
    applyBy: d.applyBy ?? '',
    durationValue: d.durationValue != null ? String(d.durationValue) : '',
    durationUnit: d.durationUnit ?? '',
    experienceMinYears: d.experienceMinYears != null ? String(d.experienceMinYears) : '',
    workHours: d.workHours ?? '',
    perks: d.perks ?? '',
    visible: false,
  }
}

/** The form's values from a job as the HR API sends it. */
function fromJob(j) {
  return {
    title: j.title ?? '',
    companyName: j.companyName ?? '',
    description: j.description ?? '',
    responsibilities: j.responsibilities ?? '',
    qualifications: j.qualifications ?? '',
    engagementTypeTagId: j.engagementTypeTagId ?? '',
    pinCode: j.pinCode ?? '',
    state: j.city?.state ?? '',
    cityTagId: j.cityTagId ?? '',
    cityLabel: j.city?.label ?? '',
    skillTagIds: (j.skills ?? []).map((s) => s.id),
    workMode: j.workMode,
    payMin: j.payMinPaise != null ? String(j.payMinPaise / 100) : '',
    payMax: j.payMaxPaise != null ? String(j.payMaxPaise / 100) : '',
    payUnit: j.payUnit ?? '',
    payDisclosed: j.payDisclosed ?? true,
    openings: String(j.openings ?? 1),
    startDate: j.startDate ?? '',
    applyBy: j.applyBy ?? '',
    durationValue: j.durationValue != null ? String(j.durationValue) : '',
    durationUnit: j.durationUnit ?? '',
    experienceMinYears: j.experienceMinYears != null ? String(j.experienceMinYears) : '',
    workHours: j.workHours ?? '',
    perks: j.perks ?? '',
    active: j.active,
    visible: j.visible,
    masked: j.masked,
  }
}

const int = (v) => (String(v).trim() === '' ? null : Number(String(v).replace(/,/g, '')))
const paise = (v) => (String(v).trim() === '' ? null : Math.round(Number(String(v).replace(/[,₹\s]/g, '')) * 100))

/** The API body from the form. */
function toBody(f) {
  return {
    title: f.title,
    companyName: f.companyName,
    description: f.description,
    responsibilities: f.responsibilities,
    qualifications: f.qualifications,
    engagementTypeTagId: f.engagementTypeTagId,
    cityTagId: f.cityTagId || null,
    pinCode: f.pinCode || null,
    skillTagIds: f.skillTagIds,
    workMode: f.workMode,
    payMinPaise: paise(f.payMin),
    payMaxPaise: paise(f.payMax),
    payUnit: f.payUnit || null,
    payDisclosed: f.payDisclosed,
    openings: int(f.openings) ?? 1,
    startDate: f.startDate || null,
    applyBy: f.applyBy || null,
    durationValue: int(f.durationValue),
    durationUnit: f.durationUnit || null,
    experienceMinYears: int(f.experienceMinYears),
    workHours: f.workHours,
    perks: f.perks,
    active: f.active,
    visible: f.visible,
    masked: f.masked,
  }
}

const FIELD_NAMES = {
  title: 'Title',
  description: 'Description',
  company_name: 'Company name',
  work_mode: 'Work mode',
  engagement_type_tag_id: 'Engagement type',
  city_tag_id: 'City (needed unless the job is remote)',
  pin_code: 'PIN code (6 digits)',
  pay_unit: 'Pay unit',
  apply_by: 'Apply by',
  start_date: 'Start date',
  skill_tag_ids: 'Skills',
  new_tags: `New skills (at most ${MAX_NEW_SKILLS} in one save)`,
  new_skills: 'New skills (2 to 40 letters, numbers, spaces, &, - or . ; a switched off skill cannot be added again)',
  new_cities: 'City (2 to 40 letters, numbers, spaces, &, - or .)',
}

// Server field codes → this page's keys, so a refused save shows under its field (spec 0020).
const CODE_TO_KEY = { title: 'title', company_name: 'companyName', description: 'description', responsibilities: 'responsibilities', qualifications: 'qualifications', workHours: 'workHours', perks: 'perks', payMinPaise: 'payMin', payMaxPaise: 'payMax', openings: 'openings', experienceMinYears: 'experienceMinYears', durationValue: 'durationValue', start_date: 'startDate', apply_by: 'applyBy', pin_code: 'pinCode' }
const NUMBER_KEYS = new Set(['payMin', 'payMax', 'openings', 'experienceMinYears', 'durationValue'])

function saveError(r) {
  if (r.data?.error === 'invalid' && r.data.message) return r.data.message
  if (r.data?.error === 'invalid') return `Please check: ${FIELD_NAMES[r.data.field] ?? r.data.field}.`
  if (r.data?.error === 'employer_not_approved') return 'That company is waiting for approval, so jobs cannot be added for it yet.'
  return switchError(r)
}

function Applicants({ jobRef }) {
  const [items, setItems] = useState(null)
  const [next, setNext] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    listApplicants(jobRef).then((r) => {
      if (!r.ok) return setError(errorMessage(r))
      setItems(r.data.items)
      setNext(r.data.nextCursor)
    })
  }, [jobRef])
  async function more() {
    setLoadingMore(true)
    const r = await listApplicants(jobRef, { cursor: next })
    setLoadingMore(false)
    if (!r.ok) return setError(errorMessage(r))
    setError('')
    setItems((all) => [...all, ...r.data.items])
    setNext(r.data.nextCursor)
  }
  return (
    <section className="mt-10">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          People who applied{items && items.length > 0 && <span className="ml-2 text-fg/45 tabular-nums">{items.length}{next ? '+' : ''}</span>}
        </h2>
        <p className="inline-flex items-center gap-1.5 text-xs text-fg/50"><Icon name="shield" className="h-3.5 w-3.5" /> Opening this list is recorded, because it shows contact details.</p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!items && !error && <Spinner />}
      {items && items.length === 0 && (
        <EmptyState icon="users" title="Nobody has applied yet">Applications show here as soon as they come in.</EmptyState>
      )}
      {items && items.length > 0 && (
        <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
          {items.map((a) => (
            <ApplicantCard key={a.applicationId} applicant={a} onChange={(changed) => setItems((all) => all.map((x) => (x.applicationId === changed.applicationId ? changed : x)))} />
          ))}
        </ul>
      )}
      {next && (
        <div className="mt-4 text-center">
          <button type="button" className={BTN_GHOST} onClick={more} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Show more'}</button>
        </div>
      )}
    </section>
  )
}

function StatusLine({ job }) {
  const badge = !job.visible ? <Badge tone="muted" icon="eyeOff">Hidden</Badge> : job.expired ? <Badge tone="warn" icon="clock">Shown as expired</Badge> : <Badge tone="ok" icon="checkCircle">Live on the board</Badge>
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-fg/55">
      <span className="tabular-nums">#{job.ref}</span>
      <span aria-hidden="true">·</span>
      <span className="capitalize">{job.status}</span>
      {badge}
    </div>
  )
}

export function Editor({ jobRef, intake = null }) {
  const navigate = useNavigate()
  const isNew = !jobRef
  const [form, setForm] = useState(() => (intake ? fromIntake(intake) : EMPTY))
  // Intake only (spec 0009): the employer step, and city and skill names the AI found that are not tags yet.
  const [employer, setEmployer] = useState(() => (intake?.employerMatch ? { mode: 'existing', ...intake.employerMatch } : null))
  const [newSkills, setNewSkills] = useState(() => (intake?.matches?.skillsNew ?? []).slice(0, MAX_NEW_SKILLS))
  const [newCity, setNewCity] = useState(() => intake?.matches?.cityNew ?? '')
  // Spec 0010: skills typed by HR on any job form (created on save, up to 5 new ones a save).
  const [typedSkills, setTypedSkills] = useState([])
  const [skillDraft, setSkillDraft] = useState('')
  const [historyKey, setHistoryKey] = useState(0)
  const [job, setJob] = useState(null)
  const [tags, setTags] = useState({ engagement_type: [], city: [], skill: [] })
  const [state, setState] = useState(isNew ? 'ready' : 'loading')
  const [error, setError] = useState('')
  const location = useLocation()
  const [saved, setSaved] = useState(() => location.state?.notice ?? '') // carried over from Add job
  const [busy, setBusy] = useState(false)
  // Spec 0020 (AC-13): drafted skill names that break the skill rule; HR fixes or removes each before saving.
  const [flaggedSkills, setFlaggedSkills] = useState(() => intake?.matches?.skillsFlagged ?? [])
  // A draft has no stored row, so every drafted value must pass (AC-13); an edit compares against the saved job (AC-12).
  const [initialForm, setInitialForm] = useState(null)
  const fv = useFieldForm(jobScreen, initialForm)
  // AC-13: a drafted field that breaks a rule shows its error as soon as the draft opens.
  const { checkAll } = fv
  useEffect(() => {
    if (intake) checkAll(fromIntake(intake), { focus: false })
  }, [intake, checkAll])

  const loadTags = () =>
    Promise.all(['engagement_type', 'city', 'skill'].map((k) => listTags(k))).then(([e, c, s]) => {
      setTags({ engagement_type: e.data?.items ?? [], city: c.data?.items ?? [], skill: s.data?.items ?? [] })
    })
  useEffect(() => {
    loadTags()
  }, [])
  useEffect(() => {
    if (isNew) return
    getHrJob(jobRef).then((r) => {
      if (!r.ok) {
        setError(r.status === 404 ? 'Job not found.' : errorMessage(r))
        return setState('error')
      }
      setJob(r.data.job)
      setForm(fromJob(r.data.job))
      setInitialForm(fromJob(r.data.job))
      setState('ready')
    })
  }, [jobRef, isNew])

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

  const [skillHint, setSkillHint] = useState(() =>
    (intake?.matches?.skillsNew?.length ?? 0) > MAX_NEW_SKILLS ? `The first ${MAX_NEW_SKILLS} new skills are ticked. You can add up to ${MAX_NEW_SKILLS} in one save.` : '',
  )
  const newSkillCount = new Set([...newSkills, ...typedSkills]).size
  function toggleNewSkill(name) {
    setSaved('')
    if (newSkills.includes(name)) {
      setSkillHint('')
      return setNewSkills((all) => all.filter((x) => x !== name))
    }
    if (newSkillCount >= MAX_NEW_SKILLS) return setSkillHint(TOO_MANY_SKILLS)
    setNewSkills((all) => [...all, name])
  }
  function addSkill() {
    const name = skillDraft.trim().replace(/\s+/g, ' ')
    if (!name) return
    setSaved('')
    const existing = tags.skill.find((t) => t.label.toLowerCase() === name.toLowerCase())
    if (existing) {
      // Already a skill: just tick it.
      setForm((f) => ({ ...f, skillTagIds: f.skillTagIds.includes(existing.id) ? f.skillTagIds : [...f.skillTagIds, existing.id] }))
      setSkillHint('')
    } else if (!skillName.safeParse(name).success) {
      return setSkillHint(skillName.safeParse(name).error.issues[0].message) // spec 0020 (AC-5)
    } else if (![...newSkills, ...typedSkills].some((x) => x.toLowerCase() === name.toLowerCase())) {
      if (newSkillCount >= MAX_NEW_SKILLS) return setSkillHint(TOO_MANY_SKILLS)
      setTypedSkills((all) => [...all, name])
      setSkillHint(`New skills are added when you save (up to ${MAX_NEW_SKILLS} in one save).`)
    }
    setSkillDraft('')
  }

  async function save(e) {
    e.preventDefault()
    setError('')
    setSaved('')
    // Spec 0020 (AC-3, AC-13): every field checked, and no flagged AI skill left.
    if (!fv.checkAll(form)) return setError('Please fix the fields marked in red.')
    if (flaggedSkills.length) return setError('Please fix or remove the skills marked in red.')
    setBusy(true)
    let body = toBody(form)
    if (intake) {
      // Spec 0009 AC-7: name everything a draft still needs in one go (the server would stop at the first).
      const missing = [
        !form.title.trim() && 'Title',
        (!employer || (employer.mode === 'new' && !employer.name.trim())) && 'Employer',
        !form.engagementTypeTagId && 'Engagement type',
        form.workMode !== 'remote' && !form.cityTagId && !newCity && 'City',
        !form.description.trim() && 'Description',
      ].filter(Boolean)
      if (missing.length) {
        setBusy(false)
        return setError(`Please fill in: ${missing.join(', ')}.`)
      }
      // The employer step replaces the company name field.
      const rest = { ...body }
      delete rest.companyName
      body = {
        ...rest,
        status: 'draft',
        visible: false,
        jdFileId: intake.fileId,
        ...(employer.mode === 'existing' ? { employerId: employer.id } : { employer: { name: employer.name, contactName: employer.contactName, contactPhone: employer.contactPhone, website: employer.website } }),
      }
    }
    // Spec 0011 AC-3: cities come from the official list; only new skills are sent.
    const allNewSkills = [...new Set([...newSkills, ...typedSkills])]
    body = { ...body, cityTagId: form.cityTagId || null, newSkills: allNewSkills }
    const r = isNew ? await createHrJob(body) : await updateHrJob(jobRef, { ...body, version: job.version })
    setBusy(false)
    if (!r.ok) {
      if (r.data?.error === 'duplicate') {
        // Spec 0009 AC-7: link straight to the existing job (it may be a draft).
        return setError(
          <>
            This job already exists, maybe as a draft.{' '}
            <Link to={`/recruitment/jobs/${r.data.ref}`} className="font-medium underline underline-offset-4">Open job #{r.data.ref}</Link>
          </>,
        )
      }
      if (r.data?.error === 'employer_not_approved') return setError('This employer is pending or suspended. Pick another, or ask an admin.')
      fv.fromServer(r, CODE_TO_KEY)
      return setError(saveError(r))
    }
    if (isNew) {
      const reused = r.data.job.employerReused
      const notice = reused ? `Saved. "${reused}" was already on file, so it was used and its contact details were not changed.` : ''
      return navigate(`/recruitment/jobs/${r.data.job.ref}`, { replace: true, state: notice ? { notice } : null })
    }
    setJob(r.data.job)
    setForm(fromJob(r.data.job))
    setInitialForm(fromJob(r.data.job))
    setNewCity('')
    setNewSkills([])
    setTypedSkills([])
    loadTags()
    setSaved('Saved.')
    setHistoryKey((k) => k + 1) // the History panel shows the edit straight away
  }

  if (state === 'loading') return <Spinner />
  if (state === 'error') return <Notice tone="error">{error}</Notice>

  const tagOptions = (kind) => tags[kind].map((t) => <option key={t.id} value={t.id}>{t.label}</option>)

  return (
    <>
      <Link to="/recruitment/jobs" className={BTN_TEXT}>
        <Icon name="arrowLeft" className="h-4 w-4" /> All jobs
      </Link>
      <div className="mt-4">
        <PageHeader
          title={intake ? 'New job from a JD' : isNew ? 'Add a job' : job.title}
          actions={
            !isNew &&
            job.visible && (
              <Link to={`/work/${job.ref}-${job.slug}`} className={BTN_GHOST}>
                <Icon name="eye" /> See it on the board
              </Link>
            )
          }
        >
          {!isNew ? <StatusLine job={job} /> : <p className="mt-2 text-[15px] text-fg/60">New jobs start hidden. Switch Visible on when the job is ready.</p>}
        </PageHeader>
      </div>

      {intake && intake.notes?.length > 0 && (
        <Notice tone={intake.aiOk ? 'info' : 'warn'} className="mt-6">
          <p className="font-medium">{intake.aiOk ? 'Check these before saving:' : intake.notes[0]}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {(intake.aiOk ? intake.notes : intake.notes.slice(1)).map((n) => <li key={n}>{n}</li>)}
          </ul>
        </Notice>
      )}
      <form onSubmit={save} className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_320px]" noValidate>
        <div className="space-y-6">
          <Section title="Basics" description="What the job is and where it happens.">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><Field label="Title" htmlFor="f-title"><input id="f-title" className={`${INPUT} ${badClass(fv, 'title')}`} value={form.title} onChange={set('title')} maxLength={120} required onBlur={check('title')} {...fv.props('title')} /><FieldError fv={fv} name="title" /></Field></div>
              {intake ? (
                <div className="sm:col-span-2">
                  <span className="mb-1.5 block text-sm font-medium text-fg/85">Employer</span>
                  <EmployerPicker value={employer} onChange={setEmployer} suggested={intake.draft.companyName} />
                </div>
              ) : (
                <div className="sm:col-span-2"><Field label="Company name" hint="Shown as ******** to visitors who are not signed in while Masked is on." htmlFor="f-company"><input id="f-company" className={`${INPUT} ${badClass(fv, 'companyName')}`} value={form.companyName} onChange={set('companyName')} maxLength={120} required onBlur={check('companyName')} {...fv.props('companyName')} /><FieldError fv={fv} name="companyName" /></Field></div>
              )}
              <Field label="Engagement type" htmlFor="f-type">
                <select id="f-type" className={SELECT} value={form.engagementTypeTagId} onChange={set('engagementTypeTagId')} required>
                  <option value="">Choose…</option>
                  {tagOptions('engagement_type')}
                </select>
              </Field>
              <Field label="Work mode" htmlFor="f-mode">
                <select id="f-mode" className={SELECT} value={form.workMode} onChange={set('workMode')}>
                  {WORK_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <LocationPicker
                  idPrefix="f-loc"
                  optional={form.workMode === 'remote'}
                  pinHint={form.workMode === 'remote' ? 'Not needed for remote jobs.' : 'Fills the State and suggests a town.'}
                  invalidPin={Boolean(fv.errors?.pinCode)}
                  errorPin={fv.errors?.pinCode || ''}
                  value={{ pinCode: form.pinCode, state: form.state, cityTagId: form.cityTagId, cityLabel: form.cityLabel }}
                  onChange={({ pinCode, state, cityTagId, cityLabel }) => {
                    setSaved('')
                    setForm((f) => ({ ...f, pinCode, state, cityTagId, cityLabel }))
                    if (cityTagId) setNewCity('')
                  }}
                />
              </div>
              <Field label="Openings" htmlFor="f-openings"><input id="f-openings" className={`${INPUT} ${badClass(fv, 'openings')}`} inputMode="numeric" value={form.openings} onChange={set('openings')} onBlur={check('openings')} {...fv.props('openings')} /><FieldError fv={fv} name="openings" /></Field>
            </div>
          </Section>

          <Section title="Description" description="Plain words work best. Line breaks are kept.">
            <div className="space-y-4">
              <Field label="Description" htmlFor="f-desc"><textarea id="f-desc" className={`${INPUT} min-h-32 resize-y ${badClass(fv, 'description')}`} value={form.description} onChange={set('description')} maxLength={10000} required onBlur={check('description')} {...fv.props('description')} /><FieldError fv={fv} name="description" /></Field>
              <Field label="What they will do" optional htmlFor="f-resp"><textarea id="f-resp" className={`${INPUT} min-h-24 resize-y ${badClass(fv, 'responsibilities')}`} value={form.responsibilities} onChange={set('responsibilities')} maxLength={5000} onBlur={check('responsibilities')} {...fv.props('responsibilities')} /><FieldError fv={fv} name="responsibilities" /></Field>
              <Field label="What they need" optional htmlFor="f-qual"><textarea id="f-qual" className={`${INPUT} min-h-24 resize-y ${badClass(fv, 'qualifications')}`} value={form.qualifications} onChange={set('qualifications')} maxLength={5000} onBlur={check('qualifications')} {...fv.props('qualifications')} /><FieldError fv={fv} name="qualifications" /></Field>
            </div>
          </Section>

          <Section title="Pay and dates">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Pay from (₹)" htmlFor="f-pmin"><input id="f-pmin" className={`${INPUT} ${badClass(fv, 'payMin')}`} inputMode="numeric" value={form.payMin} onChange={set('payMin')} onBlur={check('payMin')} {...fv.props('payMin')} /><FieldError fv={fv} name="payMin" /></Field>
              <Field label="Pay to (₹)" htmlFor="f-pmax"><input id="f-pmax" className={`${INPUT} ${badClass(fv, 'payMax')}`} inputMode="numeric" value={form.payMax} onChange={set('payMax')} onBlur={check('payMax')} {...fv.props('payMax')} /><FieldError fv={fv} name="payMax" /></Field>
              <Field label="Pay per" htmlFor="f-punit">
                <select id="f-punit" className={SELECT} value={form.payUnit} onChange={set('payUnit')}>
                  <option value="">Not applicable</option>
                  {PAY_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </Field>
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg/80 sm:col-span-3">
                <input type="checkbox" className="h-4 w-4 accent-yzi-orange" checked={form.payDisclosed} onChange={set('payDisclosed')} /> Show the pay publicly
              </label>
            </div>
            <div className="mt-5 grid gap-4 border-t border-fg/[0.07] pt-5 sm:grid-cols-2">
              <Field label="Start date" htmlFor="f-start"><input id="f-start" type="date" className={`${INPUT} ${badClass(fv, 'startDate')}`} value={form.startDate} onChange={set('startDate')} onBlur={check('startDate')} {...fv.props('startDate')} /><FieldError fv={fv} name="startDate" /></Field>
              <Field label="Apply by" hint="After this day (India time) the job shows as expired." htmlFor="f-applyby"><input id="f-applyby" type="date" className={`${INPUT} ${badClass(fv, 'applyBy')}`} value={form.applyBy} onChange={set('applyBy')} onBlur={check('applyBy')} {...fv.props('applyBy')} /><FieldError fv={fv} name="applyBy" /></Field>
              <Field label="Duration" htmlFor="f-dur"><input id="f-dur" className={`${INPUT} ${badClass(fv, 'durationValue')}`} inputMode="numeric" value={form.durationValue} onChange={set('durationValue')} onBlur={check('durationValue')} {...fv.props('durationValue')} /><FieldError fv={fv} name="durationValue" /></Field>
              <Field label="Duration unit" htmlFor="f-dunit">
                <select id="f-dunit" className={SELECT} value={form.durationUnit} onChange={set('durationUnit')}>
                  <option value="">None</option>
                  {DURATION_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </Field>
            </div>
          </Section>

          <Section title="Candidate and extras">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Experience (years, minimum)" htmlFor="f-exp"><input id="f-exp" className={`${INPUT} ${badClass(fv, 'experienceMinYears')}`} inputMode="numeric" value={form.experienceMinYears} onChange={set('experienceMinYears')} onBlur={check('experienceMinYears')} {...fv.props('experienceMinYears')} /><FieldError fv={fv} name="experienceMinYears" /></Field>
              <Field label="Hours" optional htmlFor="f-hours"><input id="f-hours" className={`${INPUT} ${badClass(fv, 'workHours')}`} value={form.workHours} onChange={set('workHours')} maxLength={500} onBlur={check('workHours')} {...fv.props('workHours')} /><FieldError fv={fv} name="workHours" /></Field>
              <div className="sm:col-span-2"><Field label="Perks" optional htmlFor="f-perks"><input id="f-perks" className={`${INPUT} ${badClass(fv, 'perks')}`} value={form.perks} onChange={set('perks')} maxLength={500} onBlur={check('perks')} {...fv.props('perks')} /><FieldError fv={fv} name="perks" /></Field></div>
              <div className="sm:col-span-2">
                <span className="mb-2 block text-sm font-medium text-fg/85">Skills</span>
                <div className="flex flex-wrap gap-2">
                  {tags.skill.map((t) => {
                    const on = form.skillTagIds.includes(t.id)
                    return (
                      <Chip key={t.id} on={on} onClick={() => { setSaved(''); setForm((f) => ({ ...f, skillTagIds: on ? f.skillTagIds.filter((x) => x !== t.id) : [...f.skillTagIds, t.id] })) }}>
                        {t.label}
                      </Chip>
                    )
                  })}
                  {intake && (intake.matches.skillsNew ?? []).map((name) => (
                    <Chip key={`new-${name}`} on={newSkills.includes(name)} onClick={() => toggleNewSkill(name)}>
                      {name} (new)
                    </Chip>
                  ))}
                  {typedSkills.map((name) => (
                    <Chip key={`typed-${name}`} on onClick={() => setTypedSkills((all) => all.filter((x) => x !== name))}>
                      {name} (new)
                    </Chip>
                  ))}
                </div>
                {flaggedSkills.length > 0 && (
                  <div className="mt-3 space-y-2" data-field="flaggedSkills">
                    <p className="text-xs text-red-500">These drafted skills cannot be saved as written. Fix or remove each one.</p>
                    {flaggedSkills.map((f) => (
                      <div key={`flag-${f.name}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/5 px-3 py-2 text-sm">
                        <span className="font-medium">{f.name}</span>
                        <span className="text-xs text-red-500">{f.message}</span>
                        <span className="ml-auto flex gap-2">
                          <button type="button" className={`${BTN_TEXT} text-xs`} onClick={() => { setSkillDraft(f.name); setFlaggedSkills((all) => all.filter((x) => x !== f)) }}>Fix</button>
                          <button type="button" className={`${BTN_TEXT} text-xs`} onClick={() => setFlaggedSkills((all) => all.filter((x) => x !== f))}>Remove</button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="mt-3 flex gap-2">
                  <label htmlFor="f-skill-new" className="sr-only">Add a skill</label>
                  <input
                    id="f-skill-new"
                    className={`${INPUT} max-w-xs py-2 text-sm`}
                    placeholder="Add a skill, for example Forklift"
                    value={skillDraft}
                    maxLength={60}
                    onChange={(e) => setSkillDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return
                      e.preventDefault()
                      addSkill()
                    }}
                  />
                  <button type="button" className={BTN_GHOST} onClick={addSkill} disabled={!skillDraft.trim()}>Add</button>
                </div>
                {skillHint && <p className="mt-1.5 text-xs text-fg/55">{skillHint}</p>}
              </div>
            </div>
          </Section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-[calc(3rem+4rem+1.5rem)]">
          {intake && (
            <Section title="The JD">
              {intake.pastedText ? (
                <p className="max-h-64 overflow-auto whitespace-pre-line text-sm text-fg/75">{intake.pastedText}</p>
              ) : (
                <a href={jdFileUrl(intake.fileId)} className={BTN_GHOST}><Icon name="download" /> {intake.fileName}</a>
              )}
              <p className="mt-3 text-xs text-fg/50">
                {intake.aiOk ? 'AI filled the form from this. Check every field; nothing is saved until you press Save draft.' : 'Fill in the form from this JD. Nothing is saved until you press Save draft.'}
              </p>
            </Section>
          )}
          {/* A status move changes the switches, never the text: unsaved edits stay in the form. */}
          {!isNew && <JobStatusBar job={job} onChange={(j) => { setJob(j); setForm((f) => ({ ...f, active: j.active, visible: j.visible })); setHistoryKey((k) => k + 1) }} />}
          {!isNew && job.jdFileId && (
            <a href={jdFileUrl(job.jdFileId)} className={`${BTN_GHOST} w-full`}><Icon name="file" /> The original JD</a>
          )}
          <Section title="Who sees it">
            <div className="space-y-5">
              {[
                ['active', 'Active', 'Off shows the job greyed out as expired.'],
                // Spec 0009 AC-7: a draft is saved hidden; Visible can be switched on after Publish.
                ['visible', 'Visible', intake ? 'Drafts stay hidden. Switch this on after you publish.' : 'Off hides it from everyone but the recruitment team.', Boolean(intake)],
                ['masked', 'Masked', 'On shows the company as ******** to visitors who are not signed in.'],
              ].map(([k, label, hint, locked]) => (
                <div key={k} className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium">{label}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-fg/50">{hint}</div>
                  </div>
                  <Switch checked={form[k]} label={label} disabled={locked} onChange={(v) => { setSaved(''); setForm((f) => ({ ...f, [k]: v })) }} />
                </div>
              ))}
            </div>
          </Section>
          {error && <Notice tone="error">{error}</Notice>}
          {saved && <Notice tone="ok">{saved}</Notice>}
          <div className="flex gap-3">
            <button type="submit" className={`${BTN_PRIMARY} flex-1 py-3`} disabled={busy}>{busy ? 'Saving…' : intake ? 'Save draft' : isNew ? 'Add job' : 'Save changes'}</button>
            <Link to="/recruitment/jobs" className={`${BTN_GHOST} py-3`}>Cancel</Link>
          </div>
        </aside>
      </form>
      {!isNew && <Applicants jobRef={job.ref} />}
      {!isNew && <JobHistory jobRef={job.ref} refreshKey={historyKey} />}
    </>
  )
}

export default function HrJobEdit() {
  const { ref } = useParams()
  useEffect(() => {
    document.title = 'Requirement · Recruitment · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <Editor key={ref ?? 'new'} jobRef={ref ? Number(ref) : null} />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
