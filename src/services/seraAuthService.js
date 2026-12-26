// The ONLY place the Sera login talks to the backend. Components call these
// three functions and never fetch directly. Contract: docs/sera-login-contract.md
//
// Mock mode (VITE_SERA_MOCK=true) answers everything locally, and the login
// steps swap the Google / MSG91 popups for small fake ones — no real OTP cost,
// no Google setup needed on localhost.

import { MOCK_REJOIN_CODE, findMockSessionByRejoin } from './seraMockCall'
import { cleanFirstName } from '../../netlify/lib/seraCall/cleanFirstName.js'
import { mpFetch } from './marketplaceApi'

// DEV ONLY — stripped from production builds (import.meta.env.DEV is false there).
const MOCK_CODES = import.meta.env.DEV
  ? {
      'YZI-PUNE-OCT26': { instituteName: 'Pune Institute', seatsLeft: 42 },
      'YZI-FULL-TEST': { instituteName: 'Full Test Institute', seatsLeft: 0 },
    }
  : {}

const FRIENDLY_ERROR = "We couldn't reach the server. Please try again in a minute."

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Dev server only: a production build can never run in mock mode (it would
// skip payment and the real checks), even if VITE_SERA_MOCK is set by mistake.
export function isMockMode() {
  return import.meta.env.DEV && import.meta.env.VITE_SERA_MOCK === 'true'
}

// POSTs JSON and returns the parsed body, or null if the endpoint is missing,
// errored, or answered with something that isn't JSON (e.g. the SPA fallback).
async function postJson(path, body) {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.headers.get('content-type')?.includes('application/json')) return null
    return await res.json()
  } catch {
    return null
  }
}

// → { valid: true, instituteName, seatsLeft } — a campus code
//   | { valid: true, kind: 'rejoin' } — a one-time code to continue a dropped interview
//   | { valid: false, reason } — reason: 'not_found' | 'expired' | 'used' | 'unavailable'
export async function checkStudentCode(code) {
  const clean = String(code || '').trim().toUpperCase()

  if (import.meta.env.DEV && isMockMode()) {
    await wait(350)
    // DEV ONLY — rejoin codes from a mock dropped call (seraSessionService).
    if (import.meta.env.DEV && clean.startsWith('REJOIN-')) {
      if (clean === 'REJOIN-EXPIRED') return { valid: false, reason: 'expired' }
      const dropped = findMockSessionByRejoin({ code: clean })
      if (dropped?.rejoinUsed) return { valid: false, reason: 'used' }
      if (dropped || clean === MOCK_REJOIN_CODE) return { valid: true, kind: 'rejoin' }
      return { valid: false, reason: 'not_found' }
    }
    const hit = MOCK_CODES[clean]
    return hit ? { valid: true, ...hit } : { valid: false, reason: 'not_found' }
  }

  const data = await postJson('/api/sera/student-code/check', { code: clean })
  if (!data || typeof data.valid !== 'boolean') return { valid: false, reason: 'unavailable' }
  return data
}

// → { ok: true, login: { route, firstName, email, phone, studentCode } } | { ok: false, error }
// (the hook turns `login` into the session — src/shared/seraSession.js)
// Either `google` or `manual` ({ name, email } typed by a candidate without Google) is set.
// `practiceJobId` (spec 0016): a Practice interview for one real job from the job feed (New User only).
export async function completeLogin({ route, google, manual = null, phone, msg91Token, studentCode, practiceJobId = null }) {
  if (import.meta.env.DEV && isMockMode()) {
    await wait(400)
    const code = route === 'student' ? String(studentCode || '').trim().toUpperCase() : null
    return {
      ok: true,
      login: { route, firstName: cleanFirstName((google ?? manual).name), email: (google ?? manual).email.toLowerCase(), phone, studentCode: code },
    }
  }

  // The server verifies the Google token, the student code and (once configured) the MSG91 token.
  const data = await postJson('/api/sera/login', {
    route,
    google: google ?? undefined,
    manual: google ? undefined : manual,
    phone,
    msg91Token,
    studentCode: route === 'student' ? studentCode : null,
    ...(practiceJobId ? { practiceJobId } : {}),
  })
  if (!data || typeof data.ok !== 'boolean') return { ok: false, error: data?.error || FRIENDLY_ERROR }
  return data
}

// Sign in with only the WhatsApp number + OTP: reopens the interview that number already has.
// → { ok: true, resumed: true, login } | { ok: false, error }
export async function phoneLogin({ phone, msg91Token }) {
  if (import.meta.env.DEV && isMockMode()) {
    await wait(400)
    return { ok: false, error: 'No interview found for this number. Choose New User or Student to start one.' }
  }
  const data = await postJson('/api/sera/phone-login', { phone, msg91Token })
  if (!data || typeof data.ok !== 'boolean') return { ok: false, error: data?.error || FRIENDLY_ERROR }
  return data
}

// The showcase credential: a demo code signs in with no Google and no WhatsApp OTP.
// The server accepts it only for a code flagged `demo` (seat-capped, rate-limited).
// → { ok: true, login } | { ok: false, error }
export async function completeDemoLogin({ code, name }) {
  const clean = String(code || '').trim().toUpperCase()
  if (import.meta.env.DEV && isMockMode()) {
    await wait(400)
    if (clean !== 'YZI-DEMO') return { ok: false, error: "That demo code isn't valid." }
    return {
      ok: true,
      login: { route: 'student', firstName: cleanFirstName(name) || 'Demo', email: 'demo-mock@demo.yziworks.com', phone: '', studentCode: clean },
    }
  }
  const data = await postJson('/api/sera/demo-login', { code: clean, name: String(name || '').trim() })
  if (!data || typeof data.ok !== 'boolean') return { ok: false, error: data?.error || FRIENDLY_ERROR }
  return data
}

// DEV ONLY — /meet-sera?testlogin=visitor|student skips the login entirely
// ('visitor' = the New User route id).
// Active only in the Vite dev server AND mock mode; in a production build
// import.meta.env.DEV is `false`, so this always returns null and the sample
// profiles below are stripped from the bundle.
export function getDevTestSession(kind) {
  if (!import.meta.env.DEV || !isMockMode()) return null
  if (kind === 'visitor') {
    return { firstName: 'Test', email: 'visitor.test@gmail.com', phone: '9876543210', route: 'visitor', studentCode: null }
  }
  if (kind === 'student') {
    return { firstName: 'Test', email: 'student.test@gmail.com', phone: '9876543211', route: 'student', studentCode: 'YZI-PUNE-OCT26' }
  }
  return null
}

// Sign in as the person who is already signed in on this site (spec 0017: one account for Sera and Find Work).
// The server reads them from the site's own session cookie; nothing about who they are is sent from here.
// → { ok: true, login, resumed? } | { ok: false, error, signedOut?, unavailable? }
export async function memberLogin({ route = 'visitor', studentCode = null, practiceJobId = null, me = null }) {
  if (import.meta.env.DEV && isMockMode()) {
    return completeLogin({
      route,
      google: { name: me?.name || 'Member', email: me?.email || 'member@example.com', picture: null, accessToken: 'mock-google-token' },
      phone: '9876543210',
      msg91Token: 'mock',
      studentCode,
      practiceJobId,
    })
  }
  const r = await mpFetch('/api/sera/member-login', { method: 'POST', json: { route, studentCode: route === 'student' ? studentCode : null, ...(practiceJobId ? { practiceJobId } : {}) } })
  if (!r.data || typeof r.data.ok !== 'boolean') return { ok: false, unavailable: r.status === 0 || r.status >= 500, error: FRIENDLY_ERROR }
  return r.data
}
