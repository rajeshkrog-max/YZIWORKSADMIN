// Marketplace sign in (spec 0007, AC-2). The session is an HttpOnly cookie the page never sees; these
// calls only start, read and end it. `me` is cached for the page's lifetime and shared by every caller.
import { mpFetch } from './marketplaceApi'

let cached
let pending = null
const listeners = new Set()

function publish(user) {
  cached = user
  for (const fn of listeners) fn(user)
}

/** The signed in person, or null. Asks the server once per page load unless `fresh`. */
export async function getMe({ fresh = false } = {}) {
  if (!fresh && cached !== undefined) return cached
  if (!pending) {
    pending = mpFetch('/api/marketplace/me').then((r) => {
      pending = null
      publish(r.ok ? (r.data?.user ?? null) : null)
      return cached
    })
  }
  return pending
}

export function onMeChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const currentMe = () => cached

async function finish(result) {
  if (result.ok) publish(result.data?.user ?? null)
  return result
}

/** accessToken from Google's popup (src/utils/googleAuth.js). `phone` options answer a confirm_phone refusal. */
export function signInWithGoogleToken(accessToken, extra = {}) {
  return mpFetch('/api/marketplace/auth/google', { method: 'POST', json: { accessToken, ...extra } }).then(finish)
}

/** Spec 0013: add a Google account to the signed in account. Needs a fresh WhatsApp code for the account's own number. */
export function linkGoogle(accessToken, { msg91Token, mockEmail } = {}) {
  return mpFetch('/api/marketplace/me/google', { method: 'POST', json: { accessToken, msg91Token, ...(mockEmail ? { mockEmail, mockName: mockEmail.split('@')[0] } : {}) } }).then(finish)
}

export const getDemoStatus = () => mpFetch('/api/marketplace/auth/demo')
export function signInWithDemoEmail(email) {
  return mpFetch('/api/marketplace/auth/demo', { method: 'POST', json: { email } }).then(finish)
}

export function signInWithPhone({ phone, msg91Token }) {
  return mpFetch('/api/marketplace/auth/phone', { method: 'POST', json: { phone, msg91Token } }).then(finish)
}

export function signInWithEmail({ email, name, phone, msg91Token }) {
  return mpFetch('/api/marketplace/auth/email', { method: 'POST', json: { email, name, phone, msg91Token } }).then(finish)
}

export async function signOut() {
  const r = await mpFetch('/api/marketplace/auth/signout', { method: 'POST' })
  publish(null)
  return r
}
