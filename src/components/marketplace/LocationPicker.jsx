import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { INPUT, SELECT } from './ui'
import { listCitiesByState, listStates, lookupPin } from '../../services/locationService'
import { INDIAN_STATES } from '../../../netlify/lib/marketplace/indianStates.js'
import { isValidPin, placeKey } from '../../../netlify/lib/marketplace/placeNames.js'

const digitsOnly = (raw) => String(raw ?? '').replace(/\D/g, '').slice(0, 6)

/**
 * Shared PIN code -> State -> City picker (spec 0011 AC-2, AC-3).
 *
 * value: { pinCode, state, cityTagId, cityLabel }
 * onChange: ({ pinCode, state, cityTagId, cityLabel }) => void
 *
 * - Typing a 6-digit PIN looks it up on our backend (local India Post copy).
 *   - 1 state: fills State, loads its towns, and fills City when the town rule finds a unique match.
 *   - 2+ states: asks the user to choose one of those States, then loads its towns.
 *   - Unknown PIN (404): warns politely and lets the user keep it while picking State and City manually.
 * - Without a PIN, the user picks State and then City from that State's official town list.
 */
export default function LocationPicker({
  idPrefix = 'loc',
  value,
  onChange,
  optional = false,
  pinHint,
  invalidPin = false,
  invalidCity = false,
  errorPin = '',
}) {
  const listId = useId()
  const [states, setStates] = useState(INDIAN_STATES)
  const [cities, setCities] = useState([])
  const [loadingCities, setLoadingCities] = useState(false)
  const [pinStatus, setPinStatus] = useState('idle') // idle | loading | found | multi | unknown | invalid
  const [pinPlaces, setPinPlaces] = useState([])
  const [pinDistrict, setPinDistrict] = useState('')
  const [cityQuery, setCityQuery] = useState(null)
  const lastLookedUpPin = useRef('')

  const pinCode = value?.pinCode ?? ''
  const selectedState = value?.state ?? ''
  const cityTagId = value?.cityTagId ?? ''
  const cityLabel = value?.cityLabel ?? ''

  // Keep a ref to latest onChange/value so async PIN lookups don't capture stale callbacks.
  const onChangeRef = useRef(onChange)
  const valueRef = useRef(value)
  useEffect(() => {
    onChangeRef.current = onChange
    valueRef.current = value
  })

  useEffect(() => {
    let active = true
    listStates().then((r) => {
      if (active && r.ok && r.data?.states?.length) setStates(r.data.states)
    })
    return () => { active = false }
  }, [])

  // Load towns whenever the chosen State changes.
  useEffect(() => {
    if (!selectedState) return
    let active = true
    Promise.resolve().then(() => {
      if (active) setLoadingCities(true)
    })
    listCitiesByState(selectedState).then((r) => {
      if (!active) return
      setLoadingCities(false)
      if (r.ok) setCities(r.data?.items ?? [])
    })
    return () => { active = false }
  }, [selectedState])

  const visibleCities = selectedState ? cities : []

  // Look up a PIN automatically once all 6 digits are entered.
  const runPinLookup = async (pin, { autoFill = true } = {}) => {
    if (!isValidPin(pin)) {
      setPinStatus(pin.length === 6 ? 'invalid' : 'idle')
      setPinPlaces([])
      setPinDistrict('')
      return
    }
    if (lastLookedUpPin.current === pin) return
    lastLookedUpPin.current = pin
    setPinStatus('loading')
    setPinPlaces([])
    setPinDistrict('')
    const r = await lookupPin(pin)
    if (valueRef.current?.pinCode !== pin) return
    if (r.status === 404) {
      setPinStatus('unknown')
      return
    }
    if (!r.ok) {
      setPinStatus('idle')
      return
    }
    const places = r.data?.places ?? []
    const uniqueStates = [...new Set(places.map((p) => p.state).filter(Boolean))]
    setPinPlaces(places)
    if (uniqueStates.length > 1) {
      setPinStatus('multi')
      const curState = valueRef.current?.state
      if (autoFill && (!curState || !uniqueStates.includes(curState))) {
        setCityQuery(null)
        onChangeRef.current({ pinCode: pin, state: '', cityTagId: '', cityLabel: '' })
      }
      return
    }
    const st = uniqueStates[0] ?? ''
    const districts = [...new Set(places.map((p) => p.district).filter(Boolean))]
    setPinDistrict(districts.join(', '))
    setPinStatus('found')
    if (autoFill) {
      const sug = r.data?.suggestedCity ?? null
      setCityQuery(null)
      onChangeRef.current({
        pinCode: pin,
        state: st,
        cityTagId: sug?.id ?? (valueRef.current?.state === st ? valueRef.current?.cityTagId ?? '' : ''),
        cityLabel: sug?.label ?? (valueRef.current?.state === st ? valueRef.current?.cityLabel ?? '' : ''),
      })
    }
  }

  // If the form loads with an existing 6-digit PIN, check its state silently without overwriting saved city.
  useEffect(() => {
    if (isValidPin(pinCode) && !lastLookedUpPin.current) {
      runPinLookup(pinCode, { autoFill: false })
    }
  }, [pinCode])

  const multiStates = useMemo(() => [...new Set(pinPlaces.map((p) => p.state).filter(Boolean))], [pinPlaces])

  const displayCity = cityQuery ?? (cityTagId ? (visibleCities.find((c) => c.id === cityTagId)?.label ?? cityLabel) : '')

  const handlePinChange = (e) => {
    const next = digitsOnly(e.target.value)
    if (next !== lastLookedUpPin.current) lastLookedUpPin.current = ''
    setPinStatus('idle')
    setPinPlaces([])
    setPinDistrict('')
    onChange({ ...value, pinCode: next })
    if (next.length === 6) {
      runPinLookup(next, { autoFill: true })
    }
  }

  const handlePinBlur = () => {
    if (pinCode && !isValidPin(pinCode)) setPinStatus('invalid')
  }

  const handleStateChange = (e) => {
    const nextState = e.target.value
    setCityQuery(null)
    onChange({ ...value, state: nextState, cityTagId: '', cityLabel: '' })
  }

  const handleCityInput = (raw) => {
    setCityQuery(raw)
    const trimmed = raw.trim()
    if (!trimmed) {
      onChange({ ...value, cityTagId: '', cityLabel: '' })
      return
    }
    const rk = placeKey(trimmed)
    const match = visibleCities.find(
      (c) => placeKey(c.label) === rk || (c.aliases ?? []).some((a) => placeKey(a) === rk),
    )
    if (match) {
      onChange({ ...value, cityTagId: match.id, cityLabel: match.label })
    } else {
      onChange({ ...value, cityTagId: '', cityLabel: '' })
    }
  }

  const unmatchedCity = Boolean(selectedState && cityQuery !== null && cityQuery.trim() && !cityTagId)

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <div>
        <label htmlFor={`${idPrefix}-pin`} className="mb-1.5 flex items-baseline gap-1.5 text-sm font-medium text-fg/85">
          <span>PIN code</span>
          {optional && <span className="text-xs font-normal text-fg/40">Optional</span>}
        </label>
        <input
          id={`${idPrefix}-pin`}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          placeholder="e.g. 411001"
          className={`${INPUT} tabular-nums ${invalidPin || pinStatus === 'invalid' || errorPin ? 'border-red-500/60 focus:border-red-500/70 focus:ring-red-500/15' : ''}`}
          value={pinCode}
          onChange={handlePinChange}
          onBlur={handlePinBlur}
          aria-invalid={invalidPin || pinStatus === 'invalid' || Boolean(errorPin) || undefined}
        />
        {pinStatus === 'loading' && <p className="mt-1.5 text-xs text-fg/50">Checking PIN code…</p>}
        {pinStatus === 'found' && pinDistrict && <p className="mt-1.5 text-xs text-emerald-500 light:text-emerald-700">{pinDistrict}</p>}
        {pinStatus === 'multi' && (
          <p className="mt-1.5 text-xs text-amber-400 light:text-amber-700">
            This PIN covers {multiStates.join(' and ')}. Pick the State.
          </p>
        )}
        {pinStatus === 'unknown' && (
          <p className="mt-1.5 text-xs text-amber-400 light:text-amber-700">
            Not found in our list — please check it. You can still pick State and City.
          </p>
        )}
        {(pinStatus === 'invalid' || errorPin) && (
          <p className="mt-1.5 text-xs text-red-400">{errorPin || 'Please enter a valid 6 digit PIN code'}</p>
        )}
        {pinStatus === 'idle' && !errorPin && pinHint && (
          <p className="mt-1.5 text-xs text-fg/45">{pinHint}</p>
        )}
      </div>

      <div>
        <label htmlFor={`${idPrefix}-state`} className="mb-1.5 flex items-baseline gap-1.5 text-sm font-medium text-fg/85">
          <span>State / UT</span>
          {optional && <span className="text-xs font-normal text-fg/40">Optional</span>}
        </label>
        <select
          id={`${idPrefix}-state`}
          className={SELECT}
          value={selectedState}
          onChange={handleStateChange}
        >
          <option value="">Choose state…</option>
          {(pinStatus === 'multi' ? multiStates : states).map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-city`} className="mb-1.5 flex items-baseline gap-1.5 text-sm font-medium text-fg/85">
          <span>City / Town</span>
          {optional && <span className="text-xs font-normal text-fg/40">Optional</span>}
        </label>
        <input
          id={`${idPrefix}-city`}
          list={listId}
          autoComplete="off"
          disabled={!selectedState}
          placeholder={!selectedState ? 'Pick a state first' : loadingCities ? 'Loading towns…' : 'Search town…'}
          className={`${INPUT} ${invalidCity || unmatchedCity ? 'border-red-500/60 focus:border-red-500/70 focus:ring-red-500/15' : ''} disabled:opacity-60`}
          value={displayCity}
          onChange={(e) => handleCityInput(e.target.value)}
          aria-invalid={invalidCity || unmatchedCity || undefined}
        />
        <datalist id={listId}>
          {visibleCities.map((c) => (
            <option key={c.id} value={c.label} />
          ))}
        </datalist>
        {unmatchedCity && (
          <p className="mt-1.5 text-xs text-amber-400 light:text-amber-700">
            Pick a town from the {selectedState} list.
          </p>
        )}
      </div>
    </div>
  )
}
