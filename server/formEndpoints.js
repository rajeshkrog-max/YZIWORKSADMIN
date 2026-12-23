// The public website endpoints (application forms, contact form, phone OTP, file uploads).
// They began as Netlify Functions. Their handlers are reused unchanged and run here behind a
// small adapter, so the forms keep calling the same /.netlify/functions/<name> URLs (Apache
// forwards that path to this server). /api/forms/<name> is accepted as an alias.
// r2-create-upload is the exception: it is written here (applicationUploads.js) because the
// browser can no longer upload straight to R2.
import { handler as sendOtp } from '../netlify/functions/send-otp.js'
import { handler as verifyOtp } from '../netlify/functions/verify-otp.js'
import { handler as sendContact } from '../netlify/functions/send-contact.js'
import { prepareUploads } from './applicationUploads.js'
import { createRateLimiter } from '../netlify/lib/seraLogin/index.js'
import { otpVerified } from './marketplace/otp.js'
import { PHONE_TAKEN_MESSAGE, createPhoneStore, tenDigits } from './formPhones.js'
import { applicationFormFor, contactForm } from '../netlify/lib/fields/forms.js'
import { parseForm } from '../netlify/lib/fields/parseForm.js'
import { enforceOrLog, readLogOnly } from './fieldRules.js'

const TEN_MINUTES = 10 * 60 * 1000

// Netlify style handler for r2-create-upload: signed upload URLs that point back at this server.
async function r2CreateUpload(event) {
  const json = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) })
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' })
  let request
  try {
    request = JSON.parse(event.body || '{}')
  } catch {
    return json(400, { error: 'Invalid request' })
  }
  const out = prepareUploads(request, { secret: process.env.R2_SECRET_ACCESS_KEY })
  return json(out.status, out.body)
}

// QA 13 Dec item 18: one application per phone number and form. The store keeps only keyed hashes. A number is
// remembered only when MSG91 confirms the code for exactly that number (the token the form now sends), so
// nobody can lock out a number they do not hold. Old pages send no token: their application still goes
// through, but nothing is remembered.
let phoneStore = null
export const phones = () => (phoneStore ??= createPhoneStore())
export const resetPhoneStore = (store = null) => { phoneStore = store }

const json = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) })

async function checkPhone(event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' })
  let request
  try {
    request = JSON.parse(event.body || '{}')
  } catch {
    return json(400, { error: 'Invalid request' })
  }
  const phone = tenDigits(request.phone)
  if (!phone) return json(400, { error: 'Invalid phone number' })
  const taken = await phones().has(request.formType, phone)
  return json(200, taken ? { taken: true, message: PHONE_TAKEN_MESSAGE } : { taken: false })
}

// ---------- field rules (spec 0020, AC-15, AC-16) ----------
// FIELD_RULES_LOG_ONLY (a comma list of sera, early, contact) makes a family log the refusal it would have made
// and let the request through. Read once, on the first request after start (the .env is loaded by then).
let logOnlySet = null
export const logOnly = () => (logOnlySet ??= readLogOnly(process.env.FIELD_RULES_LOG_ONLY))
export const resetLogOnly = () => { logOnlySet = null }

/** Check an application's formData: null when it may go on, else the 400 answer. Every request shape carries formData. */
function applicationFieldProblem(request, route) {
  const form = applicationFormFor(request?.formType)
  if (!form || !request?.formData || typeof request.formData !== 'object') return null // the handler answers these
  const parsed = parseForm(form, request.formData)
  return enforceOrLog(logOnly(), 'early', route, parsed) ? json(400, { error: parsed.message, field: parsed.key }) : null
}

/** verify-otp with the field rules first: a refused field sends no email. */
export const guardFields = (inner) => async function fieldGuardedVerifyOtp(event) {
  let request = null
  try {
    request = JSON.parse(event.body || '{}')
  } catch {
    return inner(event)
  }
  return applicationFieldProblem(request, 'verify-otp') ?? inner(event)
}

/** Validate only, before the OTP widget opens (AC-15), so nobody redoes a code because of a field error. */
async function checkApplication(event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' })
  let request
  try {
    request = JSON.parse(event.body || '{}')
  } catch {
    return json(400, { error: 'Invalid request' })
  }
  if (!request || typeof request !== 'object') return json(400, { error: 'Invalid request' })
  if (!applicationFormFor(request.formType)) return json(400, { error: 'Invalid form type' })
  return applicationFieldProblem(request, 'check-application') ?? json(200, { ok: true })
}

/** send-contact with the field rules first. */
export const guardContact = (inner) => async function fieldGuardedContact(event) {
  let request = null
  try {
    request = JSON.parse(event.body || '{}')
  } catch {
    return inner(event)
  }
  const parsed = parseForm(contactForm, request && typeof request === 'object' ? request : {})
  if (enforceOrLog(logOnly(), 'contact', 'send-contact', parsed)) return json(400, { error: parsed.message, field: parsed.key })
  return inner(event)
}

export const guardApplication = (inner) => async function guardedVerifyOtp(event) {
  let request = null
  try {
    request = JSON.parse(event.body || '{}')
  } catch {
    // the real handler answers a bad body
  }
  const phone = tenDigits(request?.formData?.phone)
  const formType = request?.formType
  const trackable = Boolean(phone) && ['builder', 'partner'].includes(formType)
  if (trackable && (await phones().has(formType, phone))) return json(409, { error: PHONE_TAKEN_MESSAGE, code: 'phone_already_applied' })
  const out = await inner(event)
  if (trackable && out?.statusCode === 200 && request.msg91Token) {
    const proven = await otpVerified(process.env, { phone, msg91Token: String(request.msg91Token) }).catch(() => false)
    if (proven) await phones().add(formType, phone)
  }
  return out
}

// `requires` are the env names the handler needs; a missing one answers 503 instead of
// calling a provider with an empty key. `anyOf` is a list of env name groups of which one must be
// complete (the email forms work with MSG91 email or, until it is switched on, Resend). Limits are per client IP: send-otp costs an SMS,
// send-contact and verify-otp send an email, r2-create-upload hands out upload URLs.
const EMAIL_PROVIDERS = [['MSG91_AUTH_KEY', 'MSG91_EMAIL_TEMPLATE_ID'], ['RESEND_API_KEY']]

export const FORM_ROUTES = {
  'send-otp': { handler: sendOtp, requires: ['MSG91_AUTH_KEY', 'MSG91_WIDGET_ID'], limiter: createRateLimiter({ windowMs: TEN_MINUTES, max: 6 }) },
  'verify-otp': { handler: guardFields(guardApplication(verifyOtp)), requires: [], anyOf: EMAIL_PROVIDERS, limiter: createRateLimiter({ windowMs: TEN_MINUTES, max: 10 }) },
  'check-application': { handler: checkApplication, requires: [], limiter: createRateLimiter({ windowMs: TEN_MINUTES, max: 40 }) },
  'check-phone': { handler: checkPhone, requires: [], limiter: createRateLimiter({ windowMs: TEN_MINUTES, max: 40 }) },
  'send-contact': { handler: guardContact(sendContact), requires: [], anyOf: EMAIL_PROVIDERS, limiter: createRateLimiter({ windowMs: TEN_MINUTES, max: 6 }) },
  'r2-create-upload': { handler: r2CreateUpload, requires: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'], limiter: createRateLimiter({ windowMs: TEN_MINUTES, max: 30 }) },
}

const PATH_PATTERN = /^\/(?:\.netlify\/functions|api\/forms)\/([a-z0-9-]+)\/?$/

// Returns the route for a path such as /.netlify/functions/send-contact, or null.
export function matchFormRoute(pathname) {
  const name = PATH_PATTERN.exec(pathname)?.[1]
  return name && Object.hasOwn(FORM_ROUTES, name) ? { name, ...FORM_ROUTES[name] } : null
}

// The env names a route needs that are not set.
export function missingEnv(route, env = process.env) {
  const missing = route.requires.filter((name) => !env[name])
  if (route.anyOf && !route.anyOf.some((group) => group.every((name) => env[name]))) {
    // Name the first choice (MSG91), the one the site is meant to use.
    missing.push(...route.anyOf[0].filter((name) => !env[name]))
  }
  return missing
}

// Which routes are ready, for the diagnostics endpoint. Names only, never values.
export function formsStatus(env = process.env) {
  return Object.fromEntries(
    Object.entries(FORM_ROUTES).map(([name, route]) => {
      const missing = missingEnv(route, env)
      return [name, missing.length ? { ok: false, missing } : { ok: true }]
    }),
  )
}

// Runs a Netlify style handler for one request and returns { statusCode, headers, body }.
export async function runFormHandler(route, { method, path, headers, rawBody }) {
  const result = await route.handler({
    httpMethod: method,
    path,
    headers,
    body: rawBody || null,
    queryStringParameters: {},
  })
  return {
    statusCode: result?.statusCode ?? 200,
    headers: { 'Content-Type': 'application/json', ...(result?.headers ?? {}) },
    body: result?.body ?? '',
  }
}
