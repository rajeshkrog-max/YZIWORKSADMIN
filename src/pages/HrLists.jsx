import { useCallback, useEffect, useRef, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, EmptyState, INPUT, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { changeSkillEntry, listSkillEntries, mergeSkillEntry } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { skillName } from '../../netlify/lib/fields/kinds.js'

const VIEWS = [
  ['all', 'All'],
  ['not_approved', 'Not approved'],
  ['off', 'Switched off'],
]

function listError(r) {
  switch (r.data?.error) {
    case 'duplicate':
      return 'Another skill already has that name, or used to. Pick a different name, or merge the two.'
    case 'merged':
      return 'That skill was merged into another one, so it cannot be changed any more.'
    case 'invalid':
      // Spec 0020 (AC-5): the server says which skill rule the name breaks.
      return r.data?.message || (r.data?.field === 'label' ? 'Please check the skill name.' : 'That change is not allowed.')
    default:
      return errorMessage(r)
  }
}

function Row({ item, onChanged, onError, onStartMerge, merging }) {
  const [name, setName] = useState(null) // not null while renaming
  const [busy, setBusy] = useState(false)

  async function change(change) {
    setBusy(true)
    onError('')
    const r = await changeSkillEntry(item.id, change)
    setBusy(false)
    if (!r.ok) return onError(listError(r))
    setName(null)
    onChanged(r.data.entry)
  }

  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 ${merging ? 'bg-yzi-orange/[0.06]' : ''}`}>
      <div className="min-w-0 flex-1">
        {name === null ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{item.label}</span>
            {item.mergedInto && <Badge tone="neutral">Merged into {item.mergedInto.label}</Badge>}
            {!item.mergedInto && !item.approved && <Badge tone="warn">Not approved</Badge>}
            {!item.mergedInto && !item.active && <Badge tone="neutral">Switched off</Badge>}
          </div>
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              // Spec 0020 (AC-5): the shared skill rule before the server sees it.
              const rule = skillName.safeParse(name)
              if (!rule.success) return onError(rule.error.issues[0].message)
              change({ label: name })
            }}
          >
            <input className={`${INPUT} max-w-xs`} value={name} onChange={(e) => setName(e.target.value)} aria-label={`New name for ${item.label}`} maxLength={60} autoFocus />
            <button type="submit" className={BTN_PRIMARY} disabled={busy || !name.trim()}>Save name</button>
            <button type="button" className={BTN_GHOST} onClick={() => setName(null)}>Cancel</button>
          </form>
        )}
        <div className="mt-0.5 text-sm text-fg/55">
          {item.profiles} {item.profiles === 1 ? 'profile' : 'profiles'} · {item.jobs} {item.jobs === 1 ? 'job' : 'jobs'}
          {item.aliases.length > 0 && <> · also known as {item.aliases.join(', ')}</>}
        </div>
      </div>
      {!item.mergedInto && name === null && (
        <div className="flex flex-wrap items-center gap-2">
          {!item.approved && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => change({ approved: true })}>Approve</button>}
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => setName(item.label)}>Rename</button>
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => change({ active: !item.active })}>{item.active ? 'Switch off' : 'Switch on'}</button>
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => onStartMerge(item)}>{merging ? 'Cancel merge' : 'Merge into…'}</button>
        </div>
      )}
    </li>
  )
}

function Lists() {
  const [view, setView] = useState('all')
  // A link from the data check (spec 0020, AC-14) opens the list searched for that skill: ?q=<label>.
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [search, setSearch] = useState(q)
  const [items, setItems] = useState(null)
  const [itemsKey, setItemsKey] = useState('') // which view and search `items` answers
  const [next, setNext] = useState(null)
  const [totals, setTotals] = useState(null)
  const [error, setError] = useState('')
  const [from, setFrom] = useState(null) // the skill being merged away
  const [intoQ, setIntoQ] = useState('')
  const [found, setFound] = useState({ q: '', items: [] })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const timer = useRef(null)
  const run = useRef(0)

  const load = useCallback((cursor) => {
    const mine = ++run.current
    return listSkillEntries({ q: search, view, cursor }).then((r) => {
      if (mine !== run.current) return
      if (!r.ok) return setError(listError(r))
      setError('')
      setItems((old) => (cursor ? [...(old ?? []), ...r.data.items] : r.data.items))
      setItemsKey(`${view}|${search}`)
      setNext(r.data.nextCursor)
      setTotals(r.data.totals)
    })
  }, [search, view])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => () => clearTimeout(timer.current), [])
  const onSearch = (v) => {
    setQ(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSearch(v.trim()), 250)
  }

  // The merge target picker: live skills matching what is typed.
  useEffect(() => {
    const text = intoQ.trim()
    if (!from || text.length < 2) return undefined
    let alive = true
    listSkillEntries({ q: text }).then((r) => {
      if (alive && r.ok) setFound({ q: text, items: r.data.items.filter((i) => i.active && !i.mergedInto && i.id !== from.id).slice(0, 8) })
    })
    return () => {
      alive = false
    }
  }, [from, intoQ])

  const replace = (entry) => setItems((old) => old?.map((i) => (i.id === entry.id ? entry : i)))
  const reloadAfter = () => {
    setItemsKey('')
    load()
  }
  const current = items && itemsKey === `${view}|${search}` ? items : null
  const intoItems = from && found.q === intoQ.trim() ? found.items : []

  async function merge(target) {
    setBusy(true)
    setError('')
    const r = await mergeSkillEntry(from.id, target.id)
    setBusy(false)
    if (!r.ok) return setError(listError(r))
    setDone(`Merged "${from.label}" into "${target.label}". ${r.data.moved.profiles} ${r.data.moved.profiles === 1 ? 'profile' : 'profiles'} and ${r.data.moved.jobs} ${r.data.moved.jobs === 1 ? 'job' : 'jobs'} now use "${target.label}". Anyone typing "${from.label}" gets "${target.label}".`)
    setFrom(null)
    setIntoQ('')
    reloadAfter()
  }

  return (
    <>
      <PageHeader
        title="Lists"
        subtitle="Skills people typed or the recruitment team added. Approve a skill so everyone is offered it, fix a spelling, or merge a duplicate into the one it should be. You see how many profiles and jobs use a skill, never who. Cities are managed here once the location files are in."
      />
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {VIEWS.map(([id, label]) => (
          <Chip key={id} on={view === id} onClick={() => setView(id)} count={id === 'all' ? totals?.all : id === 'not_approved' ? totals?.notApproved : undefined}>{label}</Chip>
        ))}
        <input className={`${INPUT} ml-auto max-w-xs`} type="search" maxLength={40} value={q} onChange={(e) => onSearch(e.target.value)} placeholder="Search skills" aria-label="Search skills" />
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {done && <Notice tone="ok" className="mt-4">{done}</Notice>}
      {from && (
        <div className={`${CARD} mt-4 space-y-3 p-5`}>
          <p className="text-sm">Merge <strong>{from.label}</strong> into which skill? Everyone who has it will get the one you pick. This cannot be undone.</p>
          <input className={`${INPUT} max-w-sm`} value={intoQ} onChange={(e) => setIntoQ(e.target.value)} placeholder="Type the skill to keep" aria-label="Skill to keep" autoFocus />
          <ul className="flex flex-wrap gap-2">
            {intoItems.map((t) => (
              <li key={t.id}>
                <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => merge(t)}>Merge into {t.label}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4">
        {!current && !error && <Spinner />}
        {current && current.length === 0 && <EmptyState icon="layers" title="Nothing here">No skills match this view.</EmptyState>}
        {current && current.length > 0 && (
          <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
            {current.map((item) => (
              <Row
                key={item.id}
                item={item}
                merging={from?.id === item.id}
                onChanged={(entry) => {
                  setDone('')
                  replace(entry)
                  if (view !== 'all') reloadAfter()
                }}
                onError={setError}
                onStartMerge={(i) => {
                  setDone('')
                  setIntoQ('')
                  setFrom(from?.id === i.id ? null : i)
                }}
              />
            ))}
          </ul>
        )}
        {next && <div className="mt-4 text-center"><button type="button" className={BTN_GHOST} onClick={() => load(next)}>Show more</button></div>}
      </div>
    </>
  )
}

export default function HrLists() {
  useEffect(() => {
    document.title = 'Lists · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate>
        {() => (
          <>
            <HrTabs />
            <Lists />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
