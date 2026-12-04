// The marketplace session cookie (spec 0007, AC-2, call 6). Pure: the caller passes the secret and the time.
//
// Value: base64url(JSON { u, iat, m, seen }) + "." + base64url(HMAC SHA256 of the first part).
//   u     user id
//   iat   sign in time, epoch ms; never moves, so sessions_revoked_at (spec 0006 AC-20 d) keeps working
//   m     'google' | 'phone' (spec 0006: owner actions need 'google')
//   seen  last time the cookie was refreshed, epoch ms (the idle clock)
// Rights are never in the cookie: they are read from the database on every request.
import { createHmac, timingSafeEqual } from 'node:crypto'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export const SESSION_LIMITS = Object.freeze({
  idleMs: 30 * DAY, // everyone else
  privilegedIdleMs: 12 * HOUR, // HR, admin, owner
  absoluteMs: 90 * DAY,
  refreshMs: DAY,
  privilegedRefreshMs: HOUR,
})

export const SESSION_METHODS = Object.freeze(['google', 'phone'])
const MIN_SECRET_BYTES = 32

/** The secret as bytes, or null when missing or shorter than 32 bytes (then sign in answers 503). */
export function sessionKey(secret) {
  if (typeof secret !== 'string' || !secret.trim()) return null
  const s = secret.trim()
  const bytes = /^[A-Za-z0-9+/=_-]+$/.test(s) && s.length >= 43 ? Buffer.from(s, 'base64') : Buffer.from(s, 'utf8')
  return bytes.length >= MIN_SECRET_BYTES ? bytes : null
}

const b64 = (buf) => Buffer.from(buf).toString('base64url')
const mac = (key, data) => createHmac('sha256', key).update(data).digest()

/** A signed cookie value. */
export function signSession({ u, iat, m, seen }, key) {
  if (!key) throw new Error('session key missing')
  const body = b64(JSON.stringify({ u: String(u), iat, m, seen }))
  return `${body}.${b64(mac(key, body))}`
}

/** The payload of a well signed value with the right shape, else null. Constant time comparison. */
export function readSession(value, key) {
  if (!key || typeof value !== 'string' || value.length > 1024) return null
  const dot = value.indexOf('.')
  if (dot <= 0 || dot !== value.lastIndexOf('.')) return null
  const body = value.slice(0, dot)
  let given
  try {
    given = Buffer.from(value.slice(dot + 1), 'base64url')
  } catch {
    return null
  }
  const expected = mac(key, body)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  let p
  try {
    p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (!p || typeof p.u !== 'string' || !p.u) return null
  if (!Number.isFinite(p.iat) || !Number.isFinite(p.seen) || !SESSION_METHODS.includes(p.m)) return null
  return { u: p.u, iat: p.iat, m: p.m, seen: p.seen }
}

/**
 * Is the session still good at `now`, and should its cookie be refreshed? `privileged` is true when the
 * user has HR, admin or owner rights on this request (read from the database).
 * → { valid: boolean, refresh: boolean }
 */
export function sessionState(payload, { now, privileged = false }) {
  if (!payload) return { valid: false, refresh: false }
  const idle = privileged ? SESSION_LIMITS.privilegedIdleMs : SESSION_LIMITS.idleMs
  if (payload.iat > now + 60_000 || payload.seen > now + 60_000) return { valid: false, refresh: false }
  if (now - payload.iat > SESSION_LIMITS.absoluteMs) return { valid: false, refresh: false }
  if (now - payload.seen > idle) return { valid: false, refresh: false }
  const every = privileged ? SESSION_LIMITS.privilegedRefreshMs : SESSION_LIMITS.refreshMs
  return { valid: true, refresh: now - payload.seen > every }
}

/** `__Host-yzi_mp` over https, `yzi_mp` in local http development (the `__Host-` prefix needs Secure). */
export const cookieName = (secure) => (secure ? '__Host-yzi_mp' : 'yzi_mp')

/** Set-Cookie header value for a session (Max-Age runs to the absolute limit). */
export function sessionCookie(value, { secure, iat, now }) {
  const maxAge = Math.max(0, Math.floor((iat + SESSION_LIMITS.absoluteMs - now) / 1000))
  return `${cookieName(secure)}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** Set-Cookie header value that removes the session. */
export function clearSessionCookie({ secure }) {
  return `${cookieName(secure)}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** The cookies of a request as a Map (first value wins). */
export function parseCookies(header) {
  const map = new Map()
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i <= 0) continue
    const name = part.slice(0, i).trim()
    if (!map.has(name)) map.set(name, part.slice(i + 1).trim())
  }
  return map
}
