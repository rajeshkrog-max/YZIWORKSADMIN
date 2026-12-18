import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, EmptyState, Notice, PageHeader, SELECT, Spinner } from '../components/marketplace/ui'
import { formatDate } from '../components/marketplace/format'
import { useMe } from '../components/marketplace/useMe'
import { askForIntro, browseTalent, listMyRequirements } from '../services/businessService'
import { listPublicTags } from '../services/profileService'
import { errorMessage } from '../services/marketplaceApi'
import { AVAILABILITY_LABELS, AVAILABILITY_OPTIONS } from '../../netlify/lib/marketplace/availability.js'

function Person({ p, requirements, onAsked }) {
  const [pick, setPick] = useState(requirements[0]?.id ?? '')
  const [state, setState] = useState('idle') // idle | busy | done
  const [error, setError] = useState('')
  async function ask() {
    setState('busy')
    setError('')
    const r = await askForIntro({ opportunityId: pick, candidateProfileId: p.id })
    if (!r.ok) {
      setState('idle')
      return setError(r.status === 409 ? 'You already asked for this person.' : errorMessage(r))
    }
    setState('done')
    onAsked?.()
  }
  return (
    <li className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">{p.city?.label ?? 'Remote'} · {p.yearsExperience != null ? `${p.yearsExperience} yr experience` : 'Experience not shared'}</p>
          <p className="mt-1 text-xs text-fg/55">
            {AVAILABILITY_LABELS[p.availability] ?? ''}
            {p.availability === 'available_from' && p.availableFrom ? ` ${formatDate(p.availableFrom)}` : ''}
            {p.hoursPerWeek ? ` · ${p.hoursPerWeek} hours a week` : ''}
          </p>
        </div>
        {p.assessmentScore != null && <Badge tone="ok">Check score {p.assessmentScore}</Badge>}
      </div>
      {p.skills?.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{p.skills.map((s) => <Badge key={s.id ?? s.slug} tone="neutral">{s.label}</Badge>)}</div>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {state === 'done' ? (
          <Badge tone="ok" icon="checkCircle">Asked. Our team will introduce you.</Badge>
        ) : (
          <>
            <select aria-label="For which requirement" className={`${SELECT} w-56!`} value={pick} onChange={(e) => setPick(e.target.value)}>
              {requirements.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
            </select>
            <button type="button" className={BTN_GHOST} disabled={!pick || state === 'busy'} onClick={ask}>{state === 'busy' ? 'Asking…' : 'Ask for an intro'}</button>
          </>
        )}
      </div>
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
    </li>
  )
}

export default function BusinessTalent() {
  const { me, loading } = useMe()
  const [skills, setSkills] = useState([])
  const [skill, setSkill] = useState('')
  const [availability, setAvailability] = useState('')
  const [items, setItems] = useState(null)
  const [next, setNext] = useState(null)
  const [reqs, setReqs] = useState([])
  const [error, setError] = useState('')
  const [soon, setSoon] = useState(false)
  useEffect(() => {
    document.title = 'Find people · YZI Works'
  }, [])
  const userId = me?.id
  useEffect(() => {
    if (!userId) return
    listPublicTags('skill').then((r) => r.ok && setSkills(r.data.items))
    listMyRequirements().then((r) => r.ok && setReqs(r.data.items.filter((x) => ['submitted', 'draft', 'open', 'paused'].includes(x.status))))
  }, [userId])
  const load = useCallback(
    (cursor) =>
      browseTalent({ skill, availability, cursor }).then((r) => {
        if (!r.ok) return setError(r.data?.error === 'forbidden' ? 'Your business must be approved first.' : errorMessage(r))
        setError('')
        setSoon(Boolean(r.data.comingSoon))
        setItems((prev) => (cursor ? [...(prev ?? []), ...r.data.items] : r.data.items))
        setNext(r.data.nextCursor)
      }),
    [skill, availability],
  )
  useEffect(() => {
    if (userId) load()
  }, [userId, load])

  if (loading || !me) return <MpShell><Spinner /></MpShell>
  return (
    <MpShell>
      <PageHeader eyebrow="For Businesses" title="Find people" subtitle="People who chose to share their profile. You see their skills and availability, never their name. Ask us and we introduce you." actions={<Link to="/business" className={BTN_GHOST}>Back</Link>} />
      <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <Chip on={availability === ''} onClick={() => { setItems(null); setAvailability('') }}>Anyone</Chip>
        {AVAILABILITY_OPTIONS.map(([v, l]) => <Chip key={v} on={availability === v} onClick={() => { setItems(null); setAvailability(v) }}>{l}</Chip>)}
        <select aria-label="Skill" className={`${SELECT} ml-auto w-48!`} value={skill} onChange={(e) => { setItems(null); setSkill(e.target.value) }}>
          <option value="">Any skill</option>
          {skills.map((s) => <option key={s.id} value={s.slug}>{s.label}</option>)}
        </select>
      </div>
      {reqs.length === 0 && items && <Notice tone="info" className="mt-4">To ask for an intro, first <Link to="/business/requirements/new" className="underline">send a requirement</Link>.</Notice>}
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {!items && !error && <Spinner />}
      {soon && <Notice tone="info" className="mt-4">Finding people opens soon. In the meantime, send us a requirement and we will match people for you.</Notice>}
      {!soon && items?.length === 0 && <div className="mt-6"><EmptyState icon="users" title="No one matches yet">Try a different filter. More people join every day.</EmptyState></div>}
      {items?.length > 0 && <ul className="mt-6 grid gap-4 md:grid-cols-2">{items.map((p) => <Person key={p.id} p={p} requirements={reqs} />)}</ul>}
      {next && <div className="mt-6 text-center"><button type="button" className={BTN_PRIMARY} onClick={() => load(next)}>Show more</button></div>}
    </MpShell>
  )
}
