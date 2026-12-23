import { email as emailKind, personName } from '../../../../netlify/lib/fields/kinds.js'

// Spec 0020 (AC-15): the typed name and email follow the shared field rules, the same ones the server uses.
// { name, email } once both pass, else null. The server checks them again.
export function typedIdentityOrNull({ name, email }) {
  const n = personName.safeParse(name)
  const e = emailKind.safeParse(email)
  return n.success && e.success ? { name: n.data, email: e.data } : null
}

/** The message for one typed field once it has something in it, else null. */
export function typedFieldError(key, value) {
  if (!String(value ?? '').trim()) return null
  const r = (key === 'email' ? emailKind : personName).safeParse(value)
  return r.success ? null : r.error.issues[0]?.message ?? 'Please check this field'
}
