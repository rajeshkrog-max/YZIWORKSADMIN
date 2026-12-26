// Entry point for every /api/marketplace/* request (spec 0005, spec 0007). This file owns what every
// marketplace route shares:
//   - a database that cannot be reached answers 503 {"error":"marketplace_unavailable"} (spec 0005 AC-9),
//   - a known marketplace error answers its own status and body through toHttpError, with nothing logged,
//   - any other database error is logged as code and model only, never the message (spec 0005 AC-13),
//   - spec 0007 AC-23: a state changing request needs a same site Origin and the header X-YZI-Client: web,
//   - spec 0007 AC-2: the signed session cookie becomes the viewer (rights read from the database), and
//     is refreshed or cleared here,
//   - spec 0007 AC-12: any request under /api/marketplace/hr/ answers 401 without a session and 403
//     without HR rights, before anything else runs,
//   - spec 0007 AC-13: every answer carries Cache-Control: no-store and Vary: Cookie,
//   - nothing here can stop the Sera backend.
import { isDatabaseUnavailable, logDbError } from './db/client.js'
import { toHttpError } from './db/errors.js'
import { resolveViewer } from './db/viewer.js'
import { GUEST_VIEWER, canManageJobs } from '../netlify/lib/marketplace/projections.js'
import {
  clearSessionCookie,
  cookieName,
  parseCookies,
  readSession,
  sessionCookie,
  sessionKey,
  sessionState,
  signSession,
} from '../netlify/lib/marketplace/sessionCookie.js'
import { ImportFileError } from '../netlify/lib/marketplace/jobImport.js'
import { importErrorMessage } from '../netlify/lib/marketplace/jobImportRules.js'
import { DEMO_BLOCKED } from '../netlify/lib/marketplace/demoAccounts.js'
import { clientIp } from './marketplace/deps.js'
import { send } from './marketplace/http.js'
import { JOB_ROUTES } from './marketplace/routes.js'
import { CANDIDATE_ROUTES } from './marketplace/candidateRoutes.js'
import { HR_ROUTES } from './marketplace/hrRoutes.js'
import { DATA_CHECK_ROUTES } from './marketplace/dataCheckRoutes.js'
import { PAYMENT_ROUTES } from './marketplace/paymentRoutes.js'
import { WORK_ROUTES } from './marketplace/workRoutes.js'
import { ASSESSMENT_ROUTES } from './marketplace/assessmentRoutes.js'
import { BUSINESS_ROUTES } from './marketplace/businessRoutes.js'
import { REQUIREMENT_ROUTES } from './marketplace/requirementRoutes.js'
import { BUSINESS_TEAM_ROUTES } from './marketplace/businessTeamRoutes.js'
import { FEED_ROUTES } from './marketplace/feedRoutes.js'
import { TALENT_ROUTES } from './marketplace/talentRoutes.js'
import { FULFILMENT_ROUTES } from './marketplace/fulfilmentRoutes.js'
import { MATCHING_ROUTES } from './marketplace/matchingRoutes.js'
import { SEO_ROUTES } from './marketplace/seoRoutes.js'
import { USAGE_ROUTES } from './marketplace/usageRoutes.js'
import { ALERT_ROUTES } from './marketplace/alertRoutes.js'
import { r2Storage } from './marketplace/storage.js'

export const MARKETPLACE_PREFIX = '/api/marketplace/'
const HR_PREFIX = '/api/marketplace/hr/'
const DEFAULT_ORIGINS = 'https://yziworks.com,https://www.yziworks.com'

/** Routes: { method, path | pattern, handler(ctx) }. */
export const MARKETPLACE_ROUTES = [...JOB_ROUTES, ...CANDIDATE_ROUTES, ...HR_ROUTES, ...PAYMENT_ROUTES, ...WORK_ROUTES, ...ASSESSMENT_ROUTES, ...BUSINESS_ROUTES, ...REQUIREMENT_ROUTES, ...BUSINESS_TEAM_ROUTES, ...FEED_ROUTES, ...TALENT_ROUTES, ...FULFILMENT_ROUTES, ...MATCHING_ROUTES, ...SEO_ROUTES, ...USAGE_ROUTES, ...ALERT_ROUTES, ...DATA_CHECK_ROUTES]

/** The allowed origins (SITE_ORIGINS, comma separated); the first one decides https or local http. */
export function siteOrigins(env = process.env) {
  return String(env.SITE_ORIGINS || DEFAULT_ORIGINS)
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

function match(routes, method, pathname) {
  for (const r of routes) {
    if (r.method !== method) continue
    if (r.path && r.path === pathname) return { route: r, params: [] }
    if (r.pattern) {
      const m = r.pattern.exec(pathname)
      if (!m) continue
      try {
        return { route: r, params: m.slice(1).map((p) => decodeURIComponent(p)) }
      } catch {
        return null // a broken %-escape names nothing: answer 404, never leave the request hanging
      }
    }
  }
  return null
}

const SAFE_METHODS = new Set(['GET', 'HEAD'])

export function createMarketplaceHandler({ db, routes = MARKETPLACE_ROUTES, sendJson, log = console.error, env = process.env, now = () => Date.now(), storage = null, llmCall = null, payments = null }) {
  // Résumé storage (spec 0008): R2 from env, created on first use; tests pass their own.
  const files = storage ?? r2Storage(env)
  const origins = siteOrigins(env)
  const secure = origins[0]?.startsWith('https://') ?? true
  const key = sessionKey(env.MARKETPLACE_SESSION_SECRET)

  async function handleMarketplace(req, res, pathname) {
    // Real responses get the marketplace headers; the test doubles in server/db/*.test.js record sendJson.
    const reply = (status, body, extraHeaders) => (typeof res.writeHead === 'function' ? send(res, status, body, extraHeaders) : sendJson(res, status, body))
    const headers = req.headers ?? {}
    res.mpHeaders = {}

    // AC-23: Origin and custom header on every state changing request.
    if (!SAFE_METHODS.has(req.method)) {
      const origin = String(headers.origin ?? '').replace(/\/+$/, '')
      if (!origin || origin === 'null' || !origins.includes(origin) || headers['x-yzi-client'] !== 'web') {
        return reply(403, { error: 'bad_origin' })
      }
    }

    const isHr = pathname.startsWith(HR_PREFIX)
    const found = match(routes, req.method, pathname)
    if (!found && !isHr) return reply(404, { error: 'Endpoint not found', path: pathname })

    try {
      const prisma = await db.getClient()

      // The session (AC-2): signed cookie → viewer, rights from the database on every request.
      // Stateless public routes (marked `public: true`, e.g. public job feed reads) skip the DB lookup and never emit Set-Cookie.
      let viewer = GUEST_VIEWER
      let session = null
      const raw = !found?.route?.public && parseCookies(headers.cookie).get(cookieName(secure))
      if (raw && key) {
        const payload = readSession(raw, key)
        if (payload) {
          viewer = await resolveViewer(prisma, { userId: payload.u, issuedAt: payload.iat, method: payload.m })
          const t = now()
          const state = sessionState(payload, { now: t, privileged: Boolean(viewer.canManageJobs || viewer.isOwner) })
          if (!viewer.userId || !state.valid) {
            viewer = GUEST_VIEWER
            res.mpHeaders['Set-Cookie'] = clearSessionCookie({ secure })
          } else {
            session = payload
            if (state.refresh) {
              res.mpHeaders['Set-Cookie'] = sessionCookie(signSession({ ...payload, seen: t }, key), { secure, iat: payload.iat, now: t })
            }
          }
        } else {
          res.mpHeaders['Set-Cookie'] = clearSessionCookie({ secure })
        }
      }

      // AC-12: the HR area answers 401 / 403 before anything else.
      if (isHr) {
        if (!viewer.userId) return reply(401, { error: 'sign_in_required' })
        if (!canManageJobs(viewer)) return reply(403, { error: 'forbidden' })
        if (!found) return reply(404, { error: 'Endpoint not found', path: pathname })
      }

      // A demo account is shared by everyone who knows its email, so it is look only: nothing it could save
      // (profile text, a résumé, a phone, consent, business details, an assessment) may be seen by the next
      // visitor. Sign in and sign out stay open so a demo visitor can switch to a real account.
      if (viewer.isDemo && req.method !== 'GET' && req.method !== 'HEAD' && !pathname.startsWith('/api/marketplace/auth/')) return reply(403, DEMO_BLOCKED)

      const url = new URL(req.url ?? pathname, 'http://localhost')
      const ctx = {
        req,
        res,
        prisma,
        url,
        params: found.params,
        pathname,
        viewer,
        session,
        env,
        storage: files,
        llmCall,
        payments, // the Sera orders (file store), read only
        ip: clientIp(headers, req.socket?.remoteAddress),
        sendJson,
        send: (status, body, extraHeaders) => reply(status, body, extraHeaders),
        startSession({ userId, method, iat }) {
          if (!key) throw Object.assign(new Error('MARKETPLACE_SESSION_SECRET is not set'), { code: 'NO_SESSION_KEY' })
          res.mpHeaders['Set-Cookie'] = sessionCookie(signSession({ u: userId, iat, m: method, seen: iat }, key), { secure, iat, now: iat })
        },
        endSession() {
          res.mpHeaders['Set-Cookie'] = clearSessionCookie({ secure })
        },
      }
      return await found.route.handler(ctx)
    } catch (err) {
      if (err instanceof ImportFileError) {
        return reply(422, { error: err.code, message: importErrorMessage(err.code, err.headers), ...(err.headers.length ? { headers: err.headers } : {}) })
      }
      if (err?.code === 'NO_SESSION_KEY') {
        log('[marketplace] MARKETPLACE_SESSION_SECRET is not set: sign in is off')
        return reply(503, { error: 'sign_in_unavailable', message: 'Sign in is unavailable right now. Please try again later.' })
      }
      if (isDatabaseUnavailable(err)) {
        logDbError(`${req.method} ${pathname} database unavailable`, err, log)
        return reply(503, { error: 'marketplace_unavailable' })
      }
      const known = toHttpError(err)
      if (known) return reply(known.status, known.body)
      logDbError(`${req.method} ${pathname} failed`, err, log)
      return reply(500, { error: 'Internal server error' })
    }
  }

  /**
   * Spec 0017: who is signed in on this request, for the Sera sign in (same account, same cookie). → null for a guest, a
   * demo account, a revoked or expired session; otherwise the person as stored. Throws when the database is down.
   */
  handleMarketplace.identityOf = async (req) => {
    const raw = parseCookies(req.headers?.cookie).get(cookieName(secure))
    if (!raw || !key) return null
    const payload = readSession(raw, key)
    if (!payload) return null
    const prisma = await db.getClient()
    const viewer = await resolveViewer(prisma, { userId: payload.u, issuedAt: payload.iat, method: payload.m })
    if (!viewer.userId || !sessionState(payload, { now: now(), privileged: Boolean(viewer.canManageJobs || viewer.isOwner) }).valid) return null
    if (viewer.isDemo) return null
    const user = await prisma.user.findUnique({ where: { id: viewer.userId }, select: { email: true, name: true, phone: true, emailVerifiedAt: true } })
    if (!user) return null
    return { userId: viewer.userId, email: user.email.toLowerCase(), name: user.name, phone: user.phone ?? null, emailVerified: Boolean(user.emailVerifiedAt) }
  }
  return handleMarketplace
}
