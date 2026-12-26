import { useCallback, useEffect, useRef, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Chip, EmptyState, INPUT, Notice, PageHeader, SELECT, Spinner } from '../components/marketplace/ui'
import { changeSkillEntry, createCityEntry, listCityEntries, listSkillEntries, mergeSkillEntry } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { cityName, skillName } from '../../netlify/lib/fields/kinds.js'
import { INDIAN_STATES } from '../../netlify/lib/marketplace/indianStates.js'

const SKILL_VIEWS = [
  ['all', 'All'],
  ['not_approved', 'Not approved'],
  ['off', 'Switched off'],
]
const CITY_VIEWS = [
  ['all', 'All'],
  ['no_state', 'No State'],
  ['off', 'Switched off'],
]

function listError(r) {
  switch (r.data?.error) {
    case 'duplicate':
      return 'Another entry already has that name, or used to. Pick a different name, or merge the two.'
    case 'merged':
      return 'That entry was merged into another one, so it cannot be changed any more.'
    case 'merge_conflict':
      return r.data?.message || 'Cannot merge because two live jobs would become duplicates.'
    case 'invalid':
      return r.data?.message || (r.data?.field === 'label' ? 'Please check the name.' : 'That change is not allowed.')
    default:
      return errorMessage(r)
  }
}

function Row({ item, kind, onChanged, onError, onStartMerge, merging }) {
  const [name, setName] = useState(null) // not null while renaming
  const [pickState, setPickState] = useState(false)
  const [newState, setNewState] = useState('')
  const [busy, setBusy] = useState(false)
  const isCity = kind === 'city'

  async function change(changeBody) {
    setBusy(true)
    onError('')
    const r = await changeSkillEntry(item.id, changeBody)
    setBusy(false)
    if (!r.ok) return onError(listError(r))
    setName(null)
    setPickState(false)
    setNewState('')
    onChanged(r.data.entry)
  }

  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 ${merging ? 'bg-yzi-orange/[0.06]' : ''}`}>
      <div className="min-w-0 flex-1">
        {name === null ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{item.label}</span>
            {isCity && item.state && <Badge tone="neutral">{item.state}</Badge>}
            {isCity && !item.state && !item.mergedInto && <Badge tone="warn">No State</Badge>}
            {item.mergedInto && <Badge tone="neutral">Merged into {item.mergedInto.label}</Badge>}
            {!isCity && !item.mergedInto && !item.approved && <Badge tone="warn">Not approved</Badge>}
            {!item.mergedInto && !item.active && <Badge tone="neutral">Switched off</Badge>}
          </div>
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const rule = (isCity ? cityName : skillName).safeParse(name)
              if (!rule.success) return onError(rule.error.issues[0].message)
              change({ label: name })
            }}
          >
            <input className={`${INPUT} max-w-xs`} value={name} onChange={(e) => setName(e.target.value)} aria-label={`New name for ${item.label}`} maxLength={80} autoFocus />
            <button type="submit" className={BTN_PRIMARY} disabled={busy || !name.trim()}>Save name</button>
            <button type="button" className={BTN_GHOST} onClick={() => setName(null)}>Cancel</button>
          </form>
        )}
        {pickState && (
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (newState) change({ state: newState })
            }}
          >
            <select className={`${SELECT} max-w-xs`} value={newState} onChange={(e) => setNewState(e.target.value)}>
              <option value="">Choose State…</option>
              {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="submit" className={BTN_PRIMARY} disabled={busy || !newState}>Save State</button>
            <button type="button" className={BTN_GHOST} onClick={() => setPickState(false)}>Cancel</button>
          </form>
        )}
        <div className="mt-0.5 text-sm text-fg/55">
          {item.profiles} {item.profiles === 1 ? 'profile' : 'profiles'} · {item.jobs} {item.jobs === 1 ? 'job' : 'jobs'}
          {isCity && <> · {item.employers ?? 0} {(item.employers ?? 0) === 1 ? 'employer' : 'employers'}</>}
          {item.aliases.length > 0 && <> · also known as {item.aliases.join(', ')}</>}
        </div>
      </div>
      {!item.mergedInto && name === null && !pickState && (
        <div className="flex flex-wrap items-center gap-2">
          {!isCity && !item.approved && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => change({ approved: true })}>Approve</button>}
          {isCity && !item.state && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => setPickState(true)}>Set State</button>}
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => setName(item.label)}>Rename</button>
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => change({ active: !item.active })}>{item.active ? 'Switch off' : 'Switch on'}</button>
          <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => onStartMerge(item)}>{merging ? 'Cancel merge' : 'Merge into…'}</button>
        </div>
      )}
    </li>
  )
}

function Lists() {
  const [kind, setKind] = useState('skill')
  const [view, setView] = useState('all')
  const [stateFilter, setStateFilter] = useState('')
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [search, setSearch] = useState(q)
  const [items, setItems] = useState(null)
  const [itemsKey, setItemsKey] = useState('')
  const [next, setNext] = useState(null)
  const [totals, setTotals] = useState(null)
  const [error, setError] = useState('')
  const [from, setFrom] = useState(null)
  const [intoQ, setIntoQ] = useState('')
  const [found, setFound] = useState({ q: '', items: [] })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [addTown, setAddTown] = useState(false)
  const [newTownLabel, setNewTownLabel] = useState('')
  const [newTownState, setNewTownState] = useState('')
  const timer = useRef(null)
  const run = useRef(0)

  const isCity = kind === 'city'
  const views = isCity ? CITY_VIEWS : SKILL_VIEWS

  const load = useCallback((cursor) => {
    const mine = ++run.current
    const req = isCity
      ? listCityEntries({ q: search, state: stateFilter, view, cursor })
      : listSkillEntries({ q: search, view, cursor })
    return req.then((r) => {
      if (mine !== run.current) return
      if (!r.ok) return setError(listError(r))
      setError('')
      setItems((old) => (cursor ? [...(old ?? []), ...r.data.items] : r.data.items))
      setItemsKey(`${kind}|${view}|${stateFilter}|${search}`)
      setNext(r.data.nextCursor)
      setTotals(r.data.totals)
    })
  }, [isCity, kind, search, stateFilter, view])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => () => clearTimeout(timer.current), [])
  const onSearch = (v) => {
    setQ(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSearch(v.trim()), 250)
  }

  useEffect(() => {
    const text = intoQ.trim()
    if (!from || text.length < 2) return undefined
    let alive = true
    const req = isCity ? listCityEntries({ q: text, state: from.state || undefined }) : listSkillEntries({ q: text })
    req.then((r) => {
      if (alive && r.ok) setFound({ q: text, items: r.data.items.filter((i) => i.active && !i.mergedInto && i.id !== from.id).slice(0, 8) })
    })
    return () => {
      alive = false
    }
  }, [from, intoQ, isCity])

  const switchKind = (nextKind) => {
    setKind(nextKind)
    setView('all')
    setStateFilter('')
    setFrom(null)
    setIntoQ('')
    setError('')
    setDone('')
    setAddTown(false)
  }

  const replace = (entry) => setItems((old) => old?.map((i) => (i.id === entry.id ? entry : i)))
  const reloadAfter = () => {
    setItemsKey('')
    load()
  }
  const current = items && itemsKey === `${kind}|${view}|${stateFilter}|${search}` ? items : null
  const intoItems = from && found.q === intoQ.trim() ? found.items : []

  async function merge(target) {
    setBusy(true)
    setError('')
    const r = await mergeSkillEntry(from.id, target.id)
    setBusy(false)
    if (!r.ok) return setError(listError(r))
    const empPart = isCity ? ` and ${r.data.moved.employers ?? 0} ${(r.data.moved.employers ?? 0) === 1 ? 'employer' : 'employers'}` : ''
    setDone(`Merged "${from.label}" into "${target.label}". ${r.data.moved.profiles} ${r.data.moved.profiles === 1 ? 'profile' : 'profiles'}, ${r.data.moved.jobs} ${r.data.moved.jobs === 1 ? 'job' : 'jobs'}${empPart} now use "${target.label}".`)
    setFrom(null)
    setIntoQ('')
    reloadAfter()
  }

  async function addCity(e) {
    e.preventDefault()
    setError('')
    const rule = cityName.safeParse(newTownLabel)
    if (!rule.success) return setError(rule.error.issues[0].message)
    if (!newTownState) return setError('Please pick a State or Union Territory.')
    setBusy(true)
    const r = await createCityEntry({ label: newTownLabel, state: newTownState })
    setBusy(false)
    if (!r.ok) return setError(listError(r))
    setDone(`Added "${r.data.entry.label}, ${r.data.entry.state}".`)
    setNewTownLabel('')
    setNewTownState('')
    setAddTown(false)
    reloadAfter()
  }

  return (
    <>
      <PageHeader
        title="Lists"
        subtitle="Manage skills and towns across YZI Works. Approve skills, fix spellings, add missing towns, or merge duplicates. Shows counts only, never who uses an entry."
        actions={
          isCity && (
            <button type="button" className={BTN_PRIMARY} onClick={() => setAddTown((v) => !v)}>
              {addTown ? 'Cancel' : 'Add missing town'}
            </button>
          )
        }
      />
      <div className="mt-6 flex flex-wrap gap-2">
        <Chip on={!isCity} onClick={() => switchKind('skill')}>Skills</Chip>
        <Chip on={isCity} onClick={() => switchKind('city')}>Cities</Chip>
      </div>
      {isCity && addTown && (
        <form onSubmit={addCity} className={`${CARD} mt-4 flex flex-wrap items-end gap-3 p-5`}>
          <label className="min-w-48 flex-1">
            <span className="mb-1 block text-xs text-fg/60">Town / City name</span>
            <input className={INPUT} value={newTownLabel} onChange={(e) => setNewTownLabel(e.target.value)} maxLength={80} placeholder="e.g. Hinjewadi" required />
          </label>
          <label className="min-w-48">
            <span className="mb-1 block text-xs text-fg/60">State / UT</span>
            <select className={SELECT} value={newTownState} onChange={(e) => setNewTownState(e.target.value)} required>
              <option value="">Choose…</option>
              {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <button type="submit" className={BTN_PRIMARY} disabled={busy || !newTownLabel.trim() || !newTownState}>{busy ? 'Adding…' : 'Add town'}</button>
        </form>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {views.map(([id, label]) => (
          <Chip
            key={id}
            on={view === id}
            onClick={() => setView(id)}
            count={id === 'all' ? totals?.all : id === 'not_approved' ? totals?.notApproved : id === 'no_state' ? totals?.noState : undefined}
          >
            {label}
          </Chip>
        ))}
        {isCity && (
          <select className={`${SELECT} max-w-52`} value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} aria-label="Filter by State">
            <option value="">All States</option>
            {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <input className={`${INPUT} ml-auto max-w-xs`} type="search" maxLength={60} value={q} onChange={(e) => onSearch(e.target.value)} placeholder={isCity ? 'Search cities' : 'Search skills'} aria-label={isCity ? 'Search cities' : 'Search skills'} />
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {done && <Notice tone="ok" className="mt-4">{done}</Notice>}
      {from && (
        <div className={`${CARD} mt-4 space-y-3 p-5`}>
          <p className="text-sm">Merge <strong>{from.label}{from.state ? `, ${from.state}` : ''}</strong> into which {isCity ? 'city' : 'skill'}? Everyone who uses it will get the one you pick. This cannot be undone.</p>
          <input className={`${INPUT} max-w-sm`} value={intoQ} onChange={(e) => setIntoQ(e.target.value)} placeholder={isCity ? 'Type the city to keep' : 'Type the skill to keep'} aria-label="Target to keep" autoFocus />
          <ul className="flex flex-wrap gap-2">
            {intoItems.map((t) => (
              <li key={t.id}>
                <button type="button" className={BTN_GHOST} disabled={busy} onClick={() => merge(t)}>
                  Merge into {t.label}{t.state ? ` (${t.state})` : ''}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4">
        {!current && !error && <Spinner />}
        {current && current.length === 0 && <EmptyState icon="layers" title="Nothing here">No {isCity ? 'cities' : 'skills'} match this view.</EmptyState>}
        {current && current.length > 0 && (
          <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
            {current.map((item) => (
              <Row
                key={item.id}
                kind={kind}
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
