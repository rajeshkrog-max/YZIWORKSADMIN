import { useId, useMemo, useRef, useState } from 'react'
import { INPUT } from './ui'
import Icon from './icons'
import { skillName } from '../../../netlify/lib/fields/kinds.js'
import { PROFILE_LIMITS } from '../../../netlify/lib/marketplace/profileRules.js'

const MAX_NEW_PER_SAVE = 5
const MAX_DROPDOWN = 12
const QUICK_SUGGESTIONS = 6

/**
 * Compact skills picker for Edit Profile:
 * - Selected skills sit cleanly in their own removable tray at the top (never mixed into search results).
 * - Search-first combobox finds unselected skills (prefix matches first) and offers "+ Add" for new ones.
 * - No wall of 100+ pills by default: shows a small toggleable browser inside a scrollable box.
 */
export default function SkillsPicker({
  tags = [],
  selectedIds = [],
  selectedFallback = [],
  newSkills = [],
  max = PROFILE_LIMITS.skills,
  onToggleId,
  onAddNew,
  onRemoveNew,
}) {
  const listId = useId()
  const boxRef = useRef(null)
  const inputRef = useRef(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [browseOpen, setBrowseOpen] = useState(false)
  const [active, setActive] = useState(0)

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const totalSelected = selectedIds.length + newSkills.length
  const atLimit = totalSelected >= max

  const byId = useMemo(() => {
    const map = new Map()
    for (const t of selectedFallback) if (t?.id) map.set(t.id, t)
    for (const t of tags) if (t?.id) map.set(t.id, t)
    return map
  }, [tags, selectedFallback])

  const selectedTags = useMemo(
    () => selectedIds.map((id) => byId.get(id)).filter(Boolean),
    [selectedIds, byId],
  )

  const available = useMemo(
    () => tags.filter((t) => !selectedSet.has(t.id)),
    [tags, selectedSet],
  )

  const cleaned = query.trim().replace(/\s+/g, ' ')
  const needle = cleaned.toLowerCase()

  let matches = []
  let totalMatches = 0
  if (needle) {
    const prefix = []
    const rest = []
    for (const t of available) {
      const lower = t.label.toLowerCase()
      if (lower.startsWith(needle)) prefix.push(t)
      else if (lower.includes(needle)) rest.push(t)
    }
    const all = [...prefix, ...rest]
    matches = all.slice(0, MAX_DROPDOWN)
    totalMatches = all.length
  }

  const exactExists = needle
    ? tags.some((t) => t.label.toLowerCase() === needle) ||
      newSkills.some((x) => x.toLowerCase() === needle) ||
      selectedTags.some((t) => t.label.toLowerCase() === needle)
    : false

  const validNewName = needle ? skillName.safeParse(cleaned).success : false
  const canAddNew = validNewName && !exactExists && !atLimit && newSkills.length < MAX_NEW_PER_SAVE
  const newLimitHit = validNewName && !exactExists && !atLimit && newSkills.length >= MAX_NEW_PER_SAVE

  const options = matches.map((t) => ({ kind: 'tag', tag: t }))
  if (canAddNew) options.push({ kind: 'new', name: cleaned })

  const showDropdown = open && needle.length > 0
  const safeActive = options.length ? Math.min(active, options.length - 1) : 0

  const pickOption = (opt) => {
    if (!opt) return
    if (opt.kind === 'tag') {
      if (atLimit) return
      onToggleId(opt.tag.id)
    } else if (canAddNew) {
      onAddNew(opt.name)
    }
    setQuery('')
    setActive(0)
    setOpen(false)
    inputRef.current?.focus()
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false)
      return
    }
    if (e.key === 'ArrowDown' && showDropdown && options.length) {
      e.preventDefault()
      setActive((i) => (i + 1) % options.length)
    } else if (e.key === 'ArrowUp' && showDropdown && options.length) {
      e.preventDefault()
      setActive((i) => (i + options.length - 1) % options.length)
    } else if (e.key === 'Enter' && needle) {
      // Never submit the whole Profile form when pressing Enter in the skill search box.
      e.preventDefault()
      if (options.length) pickOption(options[safeActive])
    }
  }

  const quickSuggestions = available.slice(0, QUICK_SUGGESTIONS)

  return (
    <div className="space-y-4">
      {/* Selected tray */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-fg/50">Selected</span>
          <span className={`text-xs font-medium tabular-nums ${atLimit ? 'text-amber-400 light:text-amber-700' : 'text-fg/50'}`}>
            {totalSelected} / {max}
          </span>
        </div>
        {selectedTags.length === 0 && newSkills.length === 0 ? (
          <p className="rounded-xl border border-dashed border-fg/12 bg-fg/[0.02] px-3.5 py-2.5 text-sm text-fg/45">
            No skills added yet. Search below to pick what you know.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {selectedTags.map((t) => (
              <span
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-yzi-orange/50 bg-yzi-orange/12 py-1 pl-3 pr-1.5 text-sm text-fg"
              >
                <span className="truncate max-w-[14rem]">{t.label}</span>
                <button
                  type="button"
                  onClick={() => onToggleId(t.id)}
                  aria-label={`Remove ${t.label}`}
                  className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-fg/60 transition hover:bg-fg/10 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            {newSkills.map((name) => (
              <span
                key={`new-${name}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-yzi-orange/60 bg-yzi-orange/10 py-1 pl-3 pr-1.5 text-sm text-fg"
              >
                <span className="truncate max-w-[12rem]">{name}</span>
                <span className="rounded-full bg-fg/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-fg/60">new</span>
                <button
                  type="button"
                  onClick={() => onRemoveNew(name)}
                  aria-label={`Remove ${name}`}
                  className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-fg/60 transition hover:bg-fg/10 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
        {newSkills.length > 0 && (
          <p className="mt-2 text-xs text-fg/45">
            New skills are saved privately with your profile until reviewed.
          </p>
        )}
      </div>

      {/* Search combobox */}
      <div
        ref={boxRef}
        className="relative"
        onBlur={(e) => {
          if (!boxRef.current?.contains(e.relatedTarget)) setOpen(false)
        }}
      >
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/40" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search or add a skill"
            aria-expanded={showDropdown}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showDropdown && options.length ? `${listId}-${safeActive}` : undefined}
            className={`${INPUT} pl-10 ${query ? 'pr-9' : ''}`}
            placeholder={atLimit ? `Limit of ${max} skills reached` : 'Search or add a skill (e.g. Excel, Sales, React)'}
            maxLength={40}
            value={query}
            disabled={atLimit}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setActive(0)
                inputRef.current?.focus()
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-fg/45 transition hover:bg-fg/10 hover:text-fg"
            >
              <Icon name="x" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {showDropdown && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Matching skills"
            className="absolute left-0 right-0 z-30 mt-2 max-h-60 overflow-y-auto rounded-2xl border border-fg/10 bg-card py-1.5 shadow-2xl shadow-black/40 light:shadow-black/10"
          >
            {options.map((opt, i) => {
              const isAct = i === safeActive
              if (opt.kind === 'new') {
                return (
                  <li
                    key={`add-${opt.name}`}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={isAct}
                    onMouseDown={(e) => {
                      e.preventDefault()
                      pickOption(opt)
                    }}
                    onMouseEnter={() => setActive(i)}
                    className={`flex cursor-pointer items-center gap-2 border-t border-fg/[0.07] px-3.5 py-2.5 text-sm ${isAct ? 'bg-yzi-orange/12 text-fg' : 'text-accent-orange-fg'}`}
                  >
                    <Icon name="plus" className="h-4 w-4 shrink-0" />
                    <span>Add <strong>"{opt.name}"</strong> as a new skill</span>
                  </li>
                )
              }
              return (
                <li
                  key={opt.tag.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={isAct}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pickOption(opt)
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-sm ${isAct ? 'bg-fg/[0.07] text-fg' : 'text-fg/80'}`}
                >
                  <span className="truncate">{opt.tag.label}</span>
                  <Icon name="plus" className="h-3.5 w-3.5 shrink-0 text-fg/35" />
                </li>
              )
            })}
            {totalMatches > matches.length && (
              <li className="px-3.5 py-1.5 text-xs text-fg/45">
                Showing {matches.length} of {totalMatches} matches — keep typing to narrow.
              </li>
            )}
            {options.length === 0 && (
              <li className="px-3.5 py-2.5 text-sm text-fg/55">
                {exactExists
                  ? `"${cleaned}" is already added.`
                  : newLimitHit
                    ? `You can add up to ${MAX_NEW_PER_SAVE} new skills per save. Save your profile to add more.`
                    : 'No matching skills. Use 2 to 40 letters, numbers, spaces, &, - or .'}
              </li>
            )}
          </ul>
        )}
      </div>

      {atLimit && (
        <p className="text-xs text-amber-400 light:text-amber-700">
          You have picked the maximum of {max} skills. Remove one above to add another.
        </p>
      )}

      {/* Compact suggestions + collapsible browser (no wall of 100+ pills) */}
      {!atLimit && !needle && available.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-fg/45">Suggestions:</span>
            {quickSuggestions.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onToggleId(t.id)}
                className="inline-flex items-center gap-1 rounded-full border border-fg/12 bg-fg/[0.03] px-3 py-1 text-xs text-fg/75 transition hover:border-fg/30 hover:bg-fg/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
              >
                <Icon name="plus" className="h-3 w-3 text-fg/40" />
                {t.label}
              </button>
            ))}
            {available.length > QUICK_SUGGESTIONS && (
              <button
                type="button"
                aria-expanded={browseOpen}
                onClick={() => setBrowseOpen((v) => !v)}
                className="ml-auto text-xs font-medium text-fg/60 underline-offset-4 transition hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
              >
                {browseOpen ? 'Hide all' : `Browse all (${available.length})`}
              </button>
            )}
          </div>

          {browseOpen && (
            <div className="max-h-56 overflow-y-auto rounded-xl border border-fg/10 bg-fg/[0.02] p-3">
              <div className="flex flex-wrap gap-2">
                {available.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onToggleId(t.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-fg/12 bg-card/70 px-3 py-1 text-xs text-fg/75 transition hover:border-yzi-orange/40 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
                  >
                    <Icon name="plus" className="h-3 w-3 text-fg/35" />
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
