import { useEffect, useId, useRef, useState } from 'react'
import { listPublicTags } from '../../services/profileService'

const MIN = 3 // three letters, as the QA list asked; short skills such as GST, SEO and SQL still work
const LIST_PX = 224 // the list's width (w-56)

/**
 * Type to find a city or a skill among those on public jobs (Find Work's filters). The server searches by
 * the start of the name. onPick({ slug, label }); names already in `taken` are left out.
 */
export default function TagSearch({ kind, label, placeholder, taken = [], onPick, disabled = false, className = '' }) {
  const listId = useId()
  const [text, setText] = useState('')
  const [found, setFound] = useState({ q: '', items: [] })
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const [toLeft, setToLeft] = useState(false)
  const box = useRef(null)
  const q = text.trim()

  useEffect(() => {
    if (q.length < MIN) return
    let alive = true
    const timer = setTimeout(() => {
      listPublicTags(kind, { q, limit: 20, scope: 'jobs' }).then((r) => {
        if (!alive) return
        setFound({ q, items: r.data?.items ?? [] })
        setActive(0)
      })
    }, 200)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [kind, q])

  // Only answers for what is in the box now; an older answer is never offered.
  const ready = q.length >= MIN && found.q === q
  const items = ready ? found.items.filter((t) => !taken.includes(t.slug)).slice(0, 8) : []
  const show = open && ready

  // Near the right edge of a phone the list opens leftwards, so it stays on the screen.
  const openList = () => {
    setToLeft(box.current.getBoundingClientRect().left + LIST_PX > document.documentElement.clientWidth)
    setOpen(true)
  }

  const pick = (tag) => {
    onPick(tag)
    setText('')
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') return setOpen(false)
    if (!show || !items.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      pick(items[active] ?? items[0])
    }
  }

  return (
    <div className="relative" ref={box} onBlur={(e) => !box.current?.contains(e.relatedTarget) && setOpen(false)}>
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={show && items.length ? `${listId}-${active}` : undefined}
        className={className}
        placeholder={placeholder}
        value={text}
        maxLength={40}
        disabled={disabled}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value)
          openList()
        }}
        onFocus={openList}
        onKeyDown={onKeyDown}
      />
      {show && (
        <ul id={listId} role="listbox" aria-label={label} className={`absolute ${toLeft ? 'right-0' : 'left-0'} z-30 mt-2 max-h-64 w-56 overflow-y-auto rounded-2xl border border-fg/10 bg-card py-1 shadow-2xl shadow-black/40 light:shadow-black/10`}>
          {items.map((t, i) => (
            <li
              key={t.slug}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, not click: the list must not close on the input's blur first
              onMouseDown={(e) => {
                e.preventDefault()
                pick(t)
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-4 py-2 text-sm ${i === active ? 'bg-fg/[0.07] text-fg' : 'text-fg/80'}`}
            >
              {t.label}
              {t.state ? <span className="text-fg/45">, {t.state}</span> : null}
            </li>
          ))}
          {!items.length && <li className="px-4 py-2 text-sm text-fg/55">No matches in open jobs</li>}
        </ul>
      )}
    </div>
  )
}
