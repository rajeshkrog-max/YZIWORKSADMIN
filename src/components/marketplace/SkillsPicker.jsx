import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { INPUT } from './ui'
import Icon from './icons'
import { skillName } from '../../../netlify/lib/fields/kinds.js'
import { PROFILE_LIMITS } from '../../../netlify/lib/marketplace/profileRules.js'

const MAX_NEW_PER_SAVE = 5
const PAGE_SIZE = 10

const compareAsc = (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })

/**
 * Searchable paginated dropdown for skills (Edit Profile):
 * - Selected skills sit in their own removable tray at the top.
 * - Dropdown opens with the top 10 matching skills in ascending alphabetical order.
 * - Search runs immediately on every character typed, resets to 10, and lets you load 10 more at a time.
 * - Offers "+ Add" inside the dropdown when the typed skill isn't listed yet.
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
  const triggerRef = useRef(null)
  const searchRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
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
    () => tags.filter((t) => !selectedSet.has(t.id)).sort(compareAsc),
    [tags, selectedSet],
  )

  const cleaned = query.trim().replace(/\s+/g, ' ')
  const needle = cleaned.toLowerCase()

  // Prefix matches first (ascending), then substring matches (ascending).
  // When empty, all available skills appear in ascending order.
  let allMatches = available
  if (needle) {
    const prefix = []
    const rest = []
    for (const t of available) {
      const lower = t.label.toLowerCase()
      if (lower.startsWith(needle)) prefix.push(t)
      else if (lower.includes(needle)) rest.push(t)
    }
    allMatches = [...prefix, ...rest]
  }

  const visibleMatches = allMatches.slice(0, visibleCount)
  const remaining = Math.max(0, allMatches.length - visibleMatches.length)
  const nextBatch = Math.min(PAGE_SIZE, remaining)

  const exactExists = needle
    ? tags.some((t) => t.label.toLowerCase() === needle) ||
      newSkills.some((x) => x.toLowerCase() === needle) ||
      selectedTags.some((t) => t.label.toLowerCase() === needle)
    : false

  const validNewName = needle ? skillName.safeParse(cleaned).success : false
  const canAddNew = validNewName && !exactExists && !atLimit && newSkills.length < MAX_NEW_PER_SAVE
  const newLimitHit = validNewName && !exactExists && !atLimit && newSkills.length >= MAX_NEW_PER_SAVE

  const options = visibleMatches.map((t) => ({ kind: 'tag', tag: t }))
  if (canAddNew) options.push({ kind: 'new', name: cleaned })
  const safeActive = options.length ? Math.min(active, options.length - 1) : 0

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const onPointerDown = (e) => {
      if (!boxRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  const openDropdown = () => {
    if (atLimit) return
    setVisibleCount(PAGE_SIZE)
    setActive(0)
    setOpen(true)
  }

  const closeDropdown = () => {
    setOpen(false)
    setQuery('')
    setVisibleCount(PAGE_SIZE)
    setActive(0)
  }

  const pickOption = (opt) => {
    if (!opt || atLimit) return
    const willHitLimit = totalSelected + 1 >= max
    if (opt.kind === 'tag') {
      onToggleId(opt.tag.id)
    } else if (canAddNew) {
      onAddNew(opt.name)
      setQuery('')
      setVisibleCount(PAGE_SIZE)
    }
    setActive(0)
    if (willHitLimit) {
      closeDropdown()
      triggerRef.current?.focus()
    } else {
      searchRef.current?.focus()
    }
  }

  const onSearchChange = (e) => {
    setQuery(e.target.value)
    setVisibleCount(PAGE_SIZE)
    setActive(0)
  }

  const onSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
      return
    }
    if (e.key === 'ArrowDown' && options.length) {
      e.preventDefault()
      setActive((i) => (i + 1) % options.length)
    } else if (e.key === 'ArrowUp' && options.length) {
      e.preventDefault()
      setActive((i) => (i + options.length - 1) % options.length)
    } else if (e.key === 'Enter') {
      // Never submit the whole Profile form when pressing Enter inside the dropdown search.
      e.preventDefault()
      if (options.length) pickOption(options[safeActive])
    }
  }

  const onTriggerKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (open) setOpen(false)
      else openDropdown()
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      setOpen(false)
    }
  }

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
            No skills added yet. Choose from the dropdown below.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {selectedTags.map((t) => (
              <span
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-yzi-orange/50 bg-yzi-orange/12 py-1 pl-3 pr-1.5 text-sm text-fg"
              >
                <span className="max-w-[14rem] truncate">{t.label}</span>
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
                <span className="max-w-[12rem] truncate">{name}</span>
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

      {/* Paginated searchable dropdown */}
      <div ref={boxRef} className="relative">
        <button
          ref={triggerRef}
          type="button"
          disabled={atLimit}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => (open ? setOpen(false) : openDropdown())}
          onKeyDown={onTriggerKeyDown}
          className={`${INPUT} flex items-center justify-between gap-2 text-left ${atLimit ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
        >
          <span className={`flex min-w-0 items-center gap-2.5 truncate ${atLimit ? 'text-fg/45' : 'text-fg/65'}`}>
            <Icon name="search" className="h-4 w-4 shrink-0 text-fg/40" />
            <span className="truncate">
              {atLimit ? `Limit of ${max} skills reached` : 'Select or add a skill…'}
            </span>
          </span>
          <Icon name="chevronDown" className={`h-4 w-4 shrink-0 text-fg/45 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-2xl border border-fg/10 bg-card shadow-2xl shadow-black/40 light:shadow-black/10">
            {/* Search input — filters immediately on every character */}
            <div className="relative border-b border-fg/10 p-2">
              <Icon name="search" className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg/40" />
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-label="Search or add a skill"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={options.length ? `${listId}-${safeActive}` : undefined}
                className="w-full rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pl-9 pr-8 text-sm text-fg placeholder:text-fg/40 focus:border-yzi-orange/60 focus:outline-none"
                placeholder="Type to search or add a skill…"
                maxLength={40}
                value={query}
                autoComplete="off"
                onChange={onSearchChange}
                onKeyDown={onSearchKeyDown}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    setVisibleCount(PAGE_SIZE)
                    setActive(0)
                    searchRef.current?.focus()
                  }}
                  aria-label="Clear search"
                  className="absolute right-4 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-fg/45 transition hover:bg-fg/10 hover:text-fg"
                >
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Results list (10 at a time, ascending order) */}
            <ul
              id={listId}
              role="listbox"
              aria-label="Available skills"
              className="max-h-72 overflow-y-auto py-1"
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

              {options.length === 0 && (
                <li className="px-3.5 py-3 text-sm text-fg/55">
                  {exactExists
                    ? `"${cleaned}" is already added.`
                    : newLimitHit
                      ? `You can add up to ${MAX_NEW_PER_SAVE} new skills per save. Save your profile to add more.`
                      : needle
                        ? 'No matching skills. Use 2 to 40 letters, numbers, spaces, &, - or .'
                        : 'All available skills are already selected.'}
                </li>
              )}
            </ul>

            {/* Footer: Load 10 more + count */}
            {allMatches.length > 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-fg/10 bg-fg/[0.02] px-3.5 py-2">
                <span className="text-xs tabular-nums text-fg/45">
                  Showing {visibleMatches.length} of {allMatches.length}
                </span>
                {remaining > 0 && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setVisibleCount((v) => v + PAGE_SIZE)}
                    className="rounded-full border border-fg/15 bg-card px-3 py-1 text-xs font-medium text-fg/80 transition hover:border-yzi-orange/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
                  >
                    Load {nextBatch} more
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {atLimit && (
        <p className="text-xs text-amber-400 light:text-amber-700">
          You have picked the maximum of {max} skills. Remove one above to add another.
        </p>
      )}
    </div>
  )
}
