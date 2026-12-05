import { useId, useState } from 'react'
import { INPUT } from './ui'

const key = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
const NEW_CITY = /^[\p{L}\p{N} &.-]{2,40}$/u // the spec 0009 label rule, checked again on the server

/**
 * Type to search every city (spec 0010 AC-1, AC-3). Picking a listed city sends its id; a name that is not listed
 * is sent as a new city, created on save. value: { cityTagId, newCity } · onChange({ cityTagId, newCity }).
 */
export default function CityPicker({ id, cities, value, onChange, placeholder = 'Type a city', invalid = false }) {
  const listId = useId()
  const labelOf = (tagId) => cities.find((c) => c.id === tagId)?.label ?? ''
  // Until the person types, the box shows the chosen city (its name may arrive after the form) or the typed new one.
  const [typedText, setTypedText] = useState(null)
  const text = typedText ?? (value?.cityTagId ? labelOf(value.cityTagId) : value?.newCity ?? '')

  const pick = (raw) => {
    setTypedText(raw)
    const name = raw.split(',')[0] // "Pune, Maharashtra" from the list
    const match = cities.find((c) => key(c.label) === key(name))
    if (match) return onChange({ cityTagId: match.id, newCity: '' })
    onChange({ cityTagId: '', newCity: raw.trim() })
  }
  const typed = !value?.cityTagId && value?.newCity
  const bad = typed && !NEW_CITY.test(value.newCity.trim())

  return (
    <div>
      <input
        id={id}
        className={`${INPUT} ${invalid || bad ? 'border-red-400/70' : ''}`}
        list={listId}
        value={text}
        onChange={(e) => pick(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        aria-invalid={invalid || bad || undefined}
      />
      <datalist id={listId}>
        {cities.map((c) => (
          <option key={c.id} value={c.state ? `${c.label}, ${c.state}` : c.label} />
        ))}
      </datalist>
      {typed && !bad && <p className="mt-1.5 text-xs text-accent-orange-fg">"{value.newCity.trim()}" is not in the list yet. It will be added when you save.</p>}
      {bad && <p className="mt-1.5 text-xs text-red-400">Use 2 to 40 letters, numbers, spaces, &amp;, - or . for a new city.</p>}
    </div>
  )
}
