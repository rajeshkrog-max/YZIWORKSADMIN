// The one browser hook for field rules (spec 0020, AC-2, AC-3, AC-12). The page keeps its own values;
// the hook checks them with the shared schemas from netlify/lib/fields/ and holds the messages.
//
//   const fv = useFieldForm(screen, initialValues)   // screen: a z.object keyed by the page's own state keys
//   <input {...fv.props('name')} onBlur={fv.blur('name', form.name)} ... />  (or spread fv.field('name', value))
//   <FieldError fv={fv} name="name" />
//   on change: fv.change('name', value)     on submit: if (!fv.checkAll(form)) return
//   show every error without moving focus (a drafted form): fv.checkAll(form, { focus: false })
//   a refused save: fv.fromServer(result, { name: 'name', birth_date: 'birthDate' })
import { useCallback, useMemo, useState } from 'react'
import { formErrors } from '../../../netlify/lib/fields/parseForm.js'

export const SOFT_NOTE = 'Please update this to save it cleanly'

const errorId = (key) => `fe-${key}`

export function useFieldForm(screen, initialValues = null) {
  const [errors, setErrors] = useState({})
  // Initial values that already break a rule: a soft note, not an error, until edited (AC-12).
  const initialBad = useMemo(() => (initialValues ? formErrors(screen, initialValues) : {}), [screen, initialValues])
  const [edited, setEdited] = useState({})

  const checkOne = useCallback(
    (key, values) => formErrors(screen, values, { before: initialValues, keys: [key] }),
    [screen, initialValues],
  )

  /** Check one field when it loses focus (AC-3). `values` is the whole form, or the field's value alone. */
  const blur = useCallback(
    (key, valuesOrValue) => () => {
      const values = valuesOrValue && typeof valuesOrValue === 'object' && !Array.isArray(valuesOrValue) ? valuesOrValue : { [key]: valuesOrValue }
      const found = checkOne(key, values)
      setErrors((e) => {
        const next = { ...e }
        delete next[key]
        return { ...next, ...found }
      })
    },
    [checkOne],
  )

  /** Call on change: an error clears as soon as the value is valid; a typed value is never cleared. */
  const change = useCallback(
    (key, value, values = null) => {
      setEdited((d) => (d[key] ? d : { ...d, [key]: true }))
      setErrors((e) => {
        if (!e[key]) return e
        const found = checkOne(key, values ?? { [key]: value })
        if (found[key]) return { ...e, [key]: found[key] }
        const next = { ...e }
        delete next[key]
        return next
      })
    },
    [checkOne],
  )

  /** Check everything on submit; moves focus to the first invalid field (AC-3). → true when all is well. */
  const checkAll = useCallback(
    (values, { keys = null, focus = true } = {}) => {
      const found = formErrors(screen, values, { before: initialValues, keys })
      setErrors(found)
      const first = Object.keys(screen.shape).find((k) => found[k])
      if (first && focus) focusField(first)
      return !first
    },
    [screen, initialValues],
  )

  /** Show a refused save next to its field. `codes` maps the server's field code to the page key. */
  const fromServer = useCallback((result, codes = {}) => {
    const d = result?.data ?? {}
    const field = d.field
    if (!field) return false
    const key = codes[field] ?? field
    const message = d.message || (typeof d.error === 'string' && d.error !== 'invalid' && /\s/.test(d.error) ? d.error : null)
    if (!message) return false
    setErrors((e) => ({ ...e, [key]: message }))
    focusField(key)
    return true
  }, [])

  const set = useCallback((key, message) => setErrors((e) => {
    const next = { ...e }
    if (message) next[key] = message
    else delete next[key]
    return next
  }), [])

  const clear = useCallback(() => setErrors({}), [])

  const note = (key) => (!errors[key] && initialBad[key] && !edited[key] ? SOFT_NOTE : null)

  /** aria and focus wiring for an input (AC-3). */
  const props = (key) => {
    const msg = errors[key] || note(key)
    return {
      'data-field': key,
      'aria-invalid': errors[key] ? true : undefined,
      'aria-describedby': msg ? errorId(key) : undefined,
    }
  }

  return { errors, note, props, blur, change, checkAll, fromServer, set, clear, errorId }
}

/** The red border for an input with an error. */
export const badClass = (fv, name) => (fv.errors[name] ? 'border-red-500/60 focus:border-red-500/70 focus:ring-red-500/15' : '')

/** Move focus to a field marked with data-field (the first input, select or textarea inside it). */
export function focusField(key) {
  if (typeof document === 'undefined') return
  const el = document.querySelector(`[data-field="${CSS.escape(key)}"]`)
  if (!el) return
  const target = el.matches('input,select,textarea,button') ? el : el.querySelector('input,select,textarea,button')
  ;(target ?? el).focus?.()
  el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
}

// ---------- typing filters (AC-2): in typingFilters.js, which loads no Zod ----------
export { codeInput, digitInput, numberInput, phoneInput } from './typingFilters.js'
