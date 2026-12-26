// Unified Standalone Server for YZI Works & Meet Sera
// Replaces Netlify completely with a production-ready Node.js service on YZIServer.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Native .env file loader
function loadEnv() {
  // The test harness runs this server against fakes and must never pick up real keys.
  if (process.env.SERA_SKIP_DOTENV) return
  const envCandidates = [
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '.env'),
    path.resolve(process.cwd(), '.env'),
  ]
  for (const envFile of envCandidates) {
    if (fsSync.existsSync(envFile)) {
      try {
        const raw = fsSync.readFileSync(envFile, 'utf8')
        for (const line of raw.split('\n')) {
          const trimmed = line.trim()
          if (!trimmed || trimmed.startsWith('#')) continue
          const eqIdx = trimmed.indexOf('=')
          if (eqIdx !== -1) {
            const key = trimmed.slice(0, eqIdx).trim()
            const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '')
            // The real environment (pm2, a test harness) wins over the .env file.
            if (val && process.env[key] === undefined) {
              process.env[key] = val
            }
          }
        }
      } catch (e) {
        console.error('Error loading env file:', envFile, e)
      }
    }
  }
  console.log('[Sera Server] Vapi config present:', {
    publicKey: Boolean(process.env.VAPI_PUBLIC_KEY),
    squadId: Boolean(process.env.VAPI_SQUAD_ID),
    webhookSecret: Boolean(process.env.VAPI_WEBHOOK_SECRET),
  })
}
loadEnv()

import { createSession, getChosenOffer } from '../src/shared/seraSession.js'
import { sendAlert } from './alert.js'
import { cleanFirstName } from '../netlify/lib/seraCall/cleanFirstName.js'
import { generateOffers } from '../netlify/lib/seraOffers/index.js'
import { generateReport } from '../netlify/lib/seraReport/index.js'
import { RESUME_PROFILE_INSTRUCTIONS, RESUME_PROFILE_PROPERTIES, resumeProfile } from '../netlify/lib/seraResume/profile.js'
import { renderReportPdfOnServer } from '../netlify/lib/seraReport/pdfAssets.node.js'
import { generateJson } from '../netlify/lib/openai.js'
import {
  clientIp,
  createRateLimiter,
  demoIdentity,
  isValidPhone,
  verifyGoogleLogin,
  typedIdentity,
  verifyMsg91Token,
} from '../netlify/lib/seraLogin/index.js'
import { msg91NumberMatches, pickPhoneSession } from '../netlify/lib/seraLogin/phoneSignIn.js'
import {
  VapiNotConfiguredError,
  buildToolCallResults,
  createVapiCall,
  practiceNoteMessage,
  decideOutcome,
  getVapiConfig,
  parseEndOfCall,
  isShowOffersMessage,
  offerHandoffVariables,
  sendOfferHandoff,
  sessionIdFromCall,
  splitRounds,
  verifyVapiWebhook,
  createRoundTimers,
  isForward,
  roundFromServerMessage,
  sendControlMessage,
  getCall,
  callToEndOfCall,
  decideAfterCall,
  reachedOffers,
  MAX_RESTARTS,
  END_CALL,
  createSpeechTracker,
  END_CALL_RETRY_STEPS,
} from '../netlify/lib/seraVapi/index.js'
import {
  ORDER_REUSE_MS,
  createRazorpayOrder,
  listOrderPayments,
  ordersToReconcile,
  verifyWebhookSignature,
  applyPaymentEvent,
  pickPaidPayment,
  unusedPayment,
} from '../netlify/lib/seraPayment/index.js'
import { sanitizeMetaCookies, sendMetaPurchaseEvent } from '../netlify/lib/seraPayment/metaCapi.js'
import { createShutdown, installProcessHandlers } from './shutdown.js'
import { MAX_REPORT_ATTEMPTS, canClaimReport, createRecovery } from './recovery.js'
import { roundsFor } from '../src/config/seraRounds.js'
import * as store from './store.js'
import { formsStatus, logOnly, matchFormRoute, missingEnv, runFormHandler } from './formEndpoints.js'
import { seraLoginForm } from '../netlify/lib/fields/forms.js'
import { parseForm } from '../netlify/lib/fields/parseForm.js'
import { enforceOrLog } from './fieldRules.js'
import { authorizeUpload, storeUpload, UPLOAD_PATH } from './applicationUploads.js'
// Marketplace database (spec 0005). This import loads no database code: pg, Prisma and the generated
// client are imported on first use, so the database can never stop Sera from starting.
import { createMarketplaceDb } from './db/client.js'
import { createFeedSync } from './db/feedSync.js'
import { getFeedJob } from './db/feedJobs.js'
import { generatePracticeOffer } from '../netlify/lib/seraPractice/offer.js'
import { publicPractice, reservationEmailFor, snapshotFeedJob } from '../netlify/lib/seraPractice/job.js'
import { practiceAllowed } from '../netlify/lib/marketplace/feedJobs/normalize.js'
import { MARKETPLACE_PREFIX, createMarketplaceHandler, siteOrigins } from './marketplace.js'
import { checkTypedEmail } from './marketplace/emailCheck.js'
import { EMAIL_DOMAIN_MESSAGE } from '../netlify/lib/marketplace/emailDomain.js'

const PORT = Number(process.env.SERA_PORT || process.env.PORT || 4005)

// Which deploy this is. scripts/deploy-sera-vapi.sh writes the git commit and time into BUILD
// beside this server's folder; /health returns it so a deploy can confirm the new code is the code running.
const BUILD = await fs.readFile(new URL('../BUILD', import.meta.url), 'utf8').then((s) => s.trim(), () => 'dev')
const HOST = '127.0.0.1'

// --- Cloudflare R2 Client ---
function getS3Client() {
  const accountId = process.env.R2_ACCOUNT_ID
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 environment variables are not configured')
  }

  return new S3Client({
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT || `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  })
}

const BUCKET_NAME = process.env.R2_BUCKET_NAME || 'yzi-application-files'

async function streamToBuffer(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

// --- CORS ---
// The site and this API share one origin behind Apache, so browsers normally send no CORS
// request at all. A cross origin browser call is answered only for the origins below
// (SERA_ALLOWED_ORIGINS, comma separated, replaces the defaults). Webhooks are server to
// server and need no CORS.
const ALLOWED_ORIGINS = new Set(
  (process.env.SERA_ALLOWED_ORIGINS || 'https://yziworks.com,https://www.yziworks.com')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
)

function corsHeaders(origin) {
  const headers = { Vary: 'Origin' }
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS'
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Vapi-Secret, X-Razorpay-Signature'
  }
  return headers
}

// Helpers
function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json', ...corsHeaders(res.requestOrigin) })
  res.end(JSON.stringify(body))
}

const MAX_BODY_BYTES = Number(process.env.SERA_MAX_BODY_BYTES) || 25 * 1024 * 1024

// Reads the body as text. Past the limit it stops collecting, drains the rest of the upload
// without keeping it, and rejects once with a 413 so the caller can answer.
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let tooLarge = false
    req.on('data', (chunk) => {
      if (tooLarge) return
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        tooLarge = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!tooLarge) return resolve(Buffer.concat(chunks).toString('utf8'))
      reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }))
    })
    req.on('error', reject)
  })
}

// Reads a raw body. Past `limit` it stops collecting, drains the rest, and rejects once with a 413.
function readBodyBuffer(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let tooLarge = false
    req.on('data', (chunk) => {
      if (tooLarge) return
      total += chunk.length
      if (total > limit) {
        tooLarge = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!tooLarge) return resolve(Buffer.concat(chunks))
      reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }))
    })
    req.on('error', reject)
  })
}


function isAdminEmail(email) {
  const allowlist = (process.env.SERA_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  return allowlist.includes(String(email || '').toLowerCase())
}

// Public view of a session. The Vapi controlUrl (a capability to steer the live call)
// and the resume text stay on the server.
function toPublicSession(session) {
  const { vapi, resumeText, resumeRead, practice, ...rest } = session // the listing text of a practice stays on the server
  const hangUp = Boolean(vapi?.hangUpAfter && !vapi.endHandled && Date.now() >= Date.parse(vapi.hangUpAfter))
  return { ...rest, ...(practice ? { practice: publicPractice(practice) } : {}), offersShown: Boolean(vapi?.offersShownAt), callRound: vapi?.round ?? null, ...(hangUp ? { hangUp: true } : {}) }
}

// Read-modify-write one session at a time. A report takes ~30 s to build; without
// this, a late save could overwrite a newer one (e.g. "candidate ended").
const sessionLocks = new Map()
function mutateSession(sessionId, fn) {
  const run = (sessionLocks.get(sessionId) ?? Promise.resolve()).then(async () => {
    const session = await store.getSession(sessionId)
    if (!session) return null
    const result = await fn(session)
    await store.saveSession(session)
    return result
  })
  sessionLocks.set(sessionId, run.catch(() => {}))
  return run
}

// Brute-force and cost protection on the public login endpoints (per client IP).
const loginLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 15 })
const demoLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 10 })
const codeLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 60 })
const uploadLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 60 })
// Each resume read is two OpenAI calls; each order is a Razorpay request. Per client IP.
const resumeLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 })
const payLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 })
const MAX_RESUME_READS_PER_SESSION = 6
const MAX_FORGIVEN_STARTS = 3 // early-stall forgiveness per session; past this a stall is a normal end
let warnedNoMsg91 = false

// What the browser gets back from a login. `payment` is a verified payment this email has not used
// yet (a refresh or a lost tab after paying), so the page never asks to pay twice.
const publicLogin = (session) => ({
  sessionId: session.sessionId,
  route: session.route,
  firstName: session.firstName,
  email: session.email,
  phone: session.phone,
  studentCode: session.studentCode,
  payment: session.payment ?? { orderId: null, paymentId: null },
  ...(session.practice ? { practice: publicPractice(session.practice) } : {}),
})

const isRazorpayConfigured = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)

// Sends a server-side Meta Conversions API Purchase event at most once per order (deduplicated
// against the browser pixel via event_id === orderId). Non-blocking; never fails payment flows.
function triggerMetaPurchaseCapi(orderId) {
  if (!process.env.META_CAPI_ACCESS_TOKEN?.trim() || !orderId) return
  void (async () => {
    const claim = await store.updateOrder(orderId, (o) => {
      if (!o || o.status !== 'verified' || o.metaCapiSentAt) return { update: null, claimed: false }
      return { update: { metaCapiSentAt: new Date().toISOString() }, claimed: true }
    })
    if (!claim.claimed) return
    const result = await sendMetaPurchaseEvent({ order: claim.order })
    if (result.ok) {
      console.log(`[Meta CAPI] Purchase sent for order ${String(orderId).slice(0, 64)}`)
    } else if (!result.skipped) {
      console.warn(`[Meta CAPI] Purchase failed for order ${String(orderId).slice(0, 64)}: ${result.error}`)
      await store.updateOrder(orderId, () => ({ update: { metaCapiSentAt: null } }))
    }
  })().catch((err) => console.warn('[Meta CAPI] unexpected error:', err?.name || 'error'))
}

// A verified, unused payment for this email, after asking Razorpay about orders that were paid but never
// verified by the browser. Never throws: a Razorpay outage only means nothing new is found.
// `phone` narrows it to orders paid from that number: a typed (unverified) email must not unlock someone else's payment.
async function findPaymentCredit(email, phone = null, practiceJobId = null) {
  if (typeof email !== 'string' || !email.includes('@')) return null
  const orders = (await store.listOrders()).filter((o) => !phone || o.phone === phone)
  if (isRazorpayConfigured()) {
    for (const order of ordersToReconcile(orders, email, Date.now(), practiceJobId)) {
      try {
        const paid = pickPaidPayment(
          await listOrderPayments(order.orderId, { keyId: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET }),
        )
        if (!paid) continue
        // The webhook may have recorded it while we asked Razorpay: never reset an order already verified.
        const stored = await store.updateOrder(order.orderId, (o) => ({
          update: o?.status === 'verified' ? null : { paymentId: paid.id, status: 'verified', used: false, reconciled: true },
        }))
        Object.assign(order, stored.order)
        console.log(`[Payment] order ${order.orderId} was paid (${paid.status}) but never verified by the page: recovered`)
      } catch (err) {
        console.warn(`[Payment] could not check order ${order.orderId} with Razorpay: ${err.status ?? err.name}`)
      }
    }
  }
  const credit = unusedPayment(orders, email, practiceJobId)
  return credit ? { orderId: credit.orderId, paymentId: credit.paymentId } : null
}
// A practice (spec 0016) only ever finds the payment made for its own job; a normal interview never finds a practice payment.
const paymentCreditFor = (session) => findPaymentCredit(session.email, session.emailVerified === false ? session.phone : null, session.practice?.jobId ?? null)

// Practice (spec 0016): the feed job a person clicked, copied for the session. Read once, at sign in; nothing after that needs the
// marketplace database. → { ok: true, job } | { ok: false, error } (a message the person can read).
async function loadPracticeJob(jobId) {
  if (typeof jobId !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(jobId)) return { ok: false, error: 'That job is not available for practice.' }
  let found
  try {
    found = await getFeedJob(await marketplaceDb.getClient(), jobId)
  } catch (err) {
    if (err?.status === 404) return { ok: false, error: 'This job is no longer listed. Pick another one to practise.' }
    console.warn(`[Practice] could not read the job: ${err?.name ?? 'error'}`)
    return { ok: false, error: 'Practice is unavailable right now. Please try again in a few minutes.' }
  }
  if (!practiceAllowed(found.source, process.env)) return { ok: false, error: `Practice is not offered for jobs from ${found.sourceLabel || 'this list'} yet.` }
  const job = snapshotFeedJob(found)
  return job ? { ok: true, job } : { ok: false, error: 'That job is not available for practice.' }
}

// The round timers: "time is nearly up" / "time is up" notes into the live call (Vinit's and Sonia's
// prompts expect them), plus backstops. SERA_ROUND_TIME_SCALE only shrinks the delays in tests.
const ROUND_SECONDS = Object.fromEntries(roundsFor().filter((r) => r.seconds).map((r) => [r.id, r.seconds]))
const callSessions = new Map() // Vapi call id -> session id (the webhook's fast path)

// Who is speaking, from Vapi's speech-update messages: server handoffs and the hang-up wait for quiet.
const speech = createSpeechTracker()
const OFFER_HANDOFF_QUIET_MAX_MS = 8000 // the page waits on the card tap, so keep this short
// After the server's end-call, the page itself leaves the call if it is still up this much later
// (a real call, 27 Oct 2026, kept going after an accepted end-call until the 900 s cap).
const HANG_UP_GRACE_MS = 8000

const roundTimers = createRoundTimers({
  scale: Number(process.env.SERA_ROUND_TIME_SCALE) || 1,
  send: (controlUrl, message) => sendControlMessage(controlUrl, message),
  waitForQuiet: (sessionId) => speech.waitForQuiet(sessionId),
  isCurrent: async (sessionId, round, step) => {
    const s = await store.getSession(sessionId)
    const v = s?.vapi
    if (!v || v.endHandled) return false
    if (step === 'force-handoff') return v.round === 'hr' && v.sawSignals === true // Vinit still talking, per Vapi's own signals
    if (step === 'assume-final') return v.round === 'hr' && !v.sawSignals // blind: assume Vinit handed off on schedule
    if (END_CALL_RETRY_STEPS.includes(step)) return v.round === 'final' && (await callStillLive(v.callId))
    return v.round === round
  },
  // Recorded BEFORE the note is sent: a crash can lose one note but never send it twice after a restart.
  record: (sessionId, round, step) =>
    mutateSession(sessionId, (s) => {
      if (!s.vapi) return
      const steps = s.vapi.timerSteps ?? {}
      s.vapi.timerSteps = { ...steps, [round]: { ...(steps[round] ?? {}), [step]: new Date().toISOString() } }
    }),
  onEvent: ({ sessionId, round, step, ok, error }) => {
    console.log(`[Vapi] session ${sessionId.slice(0, 8)} ${round} timer ${step}: ${ok ? 'ok' : `FAILED ${error}`}`)
    if (step === 'end-call') {
      void mutateSession(sessionId, (s) => {
        if (s.vapi && !s.vapi.endHandled) s.vapi.hangUpAfter = new Date(Date.now() + HANG_UP_GRACE_MS).toISOString()
      }).catch((e) => console.error('[Vapi] could not record hang-up:', e))
    }
    if (ok && step === 'assume-final') void enterRound(sessionId, 'final', { blind: true }).catch((e) => console.error('[Vapi] assume-final failed:', e))
  },
})

// An end-call retry goes out only while the call is still live: no end-of-call report yet (checked above via
// endHandled) and, when VAPI_PRIVATE_KEY is set, Vapi does not already say "ended". A failed lookup counts as
// live: a spare end-call to a finished call is harmless, a call left running is not.
async function callStillLive(callId) {
  if (!callId || !process.env.VAPI_PRIVATE_KEY?.trim()) return true
  try {
    const call = await getCall(callId, { timeoutMs: 5000 })
    if (call?.status === 'ended') {
      console.log(`[Vapi] call ${String(callId).slice(0, 8)} already ended (${call.endedReason ?? 'no reason'}): no end-call retry`)
      return false
    }
    console.warn(`[Vapi] call ${String(callId).slice(0, 8)} still ${call?.status ?? 'live'} after end-call: sending it again`)
    return true
  } catch (err) {
    console.warn(`[Vapi] could not check call ${String(callId).slice(0, 8)} before an end-call retry: ${err.message}`)
    return true
  }
}

// Move a call forward to `round` (never backwards) and start that round's timers.
async function enterRound(sessionId, round, { blind = false } = {}) {
  const started = await mutateSession(sessionId, (s) => {
    const v = s.vapi
    if (!v || v.endHandled || !isForward(v.round, round)) return null
    v.round = round
    v.roundStartedAt = { ...(v.roundStartedAt ?? {}), [round]: new Date().toISOString() }
    return { controlUrl: v.controlUrl }
  })
  if (!started) return false
  console.log(`[Vapi] session ${sessionId.slice(0, 8)} -> ${round}${blind ? ' (assumed: no Vapi signals seen)' : ''}`)
  if (ROUND_SECONDS[round]) roundTimers.start({ sessionId, round, seconds: ROUND_SECONDS[round], controlUrl: started.controlUrl })
  return true
}

// Practice (spec 0016): once, when Sera's round starts, tell her it is a practice for one real job and that there are no offers.
// Recorded BEFORE it is sent (a crash can lose the note, never send it twice). Never sent for a normal interview. A failure is
// only logged: the call goes on, and the page picks the job by itself when Sera signals the end of screening.
async function sendPracticeNote(sessionId) {
  try {
    const claim = await mutateSession(sessionId, (s) => {
      const v = s.vapi
      if (!s.practice || !v || v.endHandled || v.practiceNoteAt || !v.controlUrl || !s.offers?.[0]) return null
      v.practiceNoteAt = new Date().toISOString()
      return { controlUrl: v.controlUrl, offer: s.offers[0] }
    })
    if (claim) {
      await sendControlMessage(claim.controlUrl, practiceNoteMessage(claim.offer))
      console.log(`[Practice] session ${String(sessionId).slice(0, 8)}: practice note sent`)
    }
  } catch (err) {
    console.warn(`[Practice] could not send the practice note: ${err.message}`)
  }
}

// Any Vapi server message that says which assistant is speaking. Never throws, never slow.
async function noteRoundSignal(message) {
  if (!message || typeof message !== 'object') return
  const call = message.call ?? {}
  const sessionId = sessionIdFromCall(call) ?? callSessions.get(call.id)
  if (!sessionId) return
  speech.note(sessionId, message) // a speech-update may not name the assistant, so before the round check
  const round = roundFromServerMessage(message)
  if (round === 'screening') await sendPracticeNote(sessionId)
  if (!round) return
  await mutateSession(sessionId, (s) => {
    if (s.vapi && !s.vapi.sawSignals) s.vapi.sawSignals = true
  })
  await enterRound(sessionId, round)
}

// Double-clicks / two tabs: one start-call and one choose per session at a time.
const inFlight = new Set()

const ALREADY_USED_MESSAGE = "You've already completed your interview with Sera — thanks for stopping by!"
const FORGIVENESS_WINDOW_MS = 90 * 1000
const REPORT_STALE_MS = 5 * 60 * 1000

// A call that stalled right at the start doesn't use up the interview: give back the
// slot, the payment and the seat. Enforced on the server (not just the client timer).
// The forgiven call is ENDED here: before, it stayed open, so a page could release and keep talking,
// over and over, on one payment. A session gets MAX_FORGIVEN_STARTS of these.
async function forgiveEarlyStall(session) {
  const v = session.vapi
  if (!v?.callId || session.report || v.endHandled || Date.now() - Date.parse(v.startedAt) > FORGIVENESS_WINDOW_MS) return false
  if ((session.forgivenStarts ?? 0) >= MAX_FORGIVEN_STARTS) return false
  session.forgivenStarts = (session.forgivenStarts ?? 0) + 1
  if (v.controlUrl) {
    await sendControlMessage(v.controlUrl, END_CALL).catch((err) => console.warn('[Vapi] could not end a forgiven call:', err.message))
  }
  callSessions.delete(v.callId)
  if (!v.admin && !v.restart) {
    await store.releaseReservation(reservationEmailFor(session)) // a practice frees only its own slot, never the normal interview's
    if (v.paymentOrderId) await store.saveOrder(v.paymentOrderId, { used: false, usedBySessionId: null })
    if (v.seatConsumedFor) await store.refundStudentSeat(v.seatConsumedFor)
  }
  // A restarted interview keeps its slot, payment and seat (they belong to the first call), and may start again.
  session.status = v.restart ? 'restart_available' : 'new'
  if (v.restart) session.restartsUsed = Math.max(0, (session.restartsUsed ?? 1) - 1)
  session.vapi = null
  session.rounds.screening = { callId: null, status: 'pending', transcript: null }
  return true
}

const REPORT_RETRY_DELAY_MS = Number(process.env.SERA_REPORT_RETRY_MS) || 20 * 1000

// The one report (and its PDF) for an interview. Runs only from the Vapi
// end-of-call webhook; the browser just polls get-report.
const PROCESS_STARTED_MS = Date.now()
let workInProgress = 0 // reports being built; a graceful stop waits for these

// `stale` is only passed by the restart recovery (server/recovery.js): it may take over a report that was
// running when the previous process stopped, once. Every claim counts in `reportAttempts`, so one interview
// can never cost more than two report runs.
async function finalizeReport(sessionId, { stale = false } = {}) {
  const claimed = await mutateSession(sessionId, (s) => {
    if (!canClaimReport(s, { stale, processStartedMs: PROCESS_STARTED_MS })) return null
    s.reportState = 'running'
    s.reportStartedAt = new Date().toISOString()
    s.reportAttempts = (s.reportAttempts ?? 0) + 1
    return structuredClone(s)
  })
  if (!claimed) return

  workInProgress += 1
  try {
    const transcripts = Object.fromEntries(['screening', 'hr', 'final'].map((r) => [r, claimed.rounds?.[r]?.transcript ?? []]))
    const llmCall = ({ prompt, schema }) => generateJson({ prompt, schema })
    const { report, validation } = await generateReport(llmCall, {
      transcripts,
      chosenOffer: getChosenOffer(claimed),
      resumeHighlights: claimed.resume?.highlight || '',
      resumeText: claimed.resumeText || '',
      profile: claimed.resume ?? null,
      route: claimed.route,
      firstName: claimed.firstName,
      interviewDate: new Date().toISOString().slice(0, 10),
    })
    if (!validation.valid) throw new Error(`report failed validation: ${validation.errors.join('; ')}`)

    let reportPdfKey = null
    try {
      const pdfBytes = await renderReportPdfOnServer(report)
      reportPdfKey = `sera-reports/${sessionId}.pdf`
      await getS3Client().send(
        new PutObjectCommand({ Bucket: BUCKET_NAME, Key: reportPdfKey, Body: Buffer.from(pdfBytes), ContentType: 'application/pdf' })
      )
    } catch (pdfErr) {
      reportPdfKey = null
      console.error('[Report] PDF render/upload failed:', pdfErr.message)
    }

    await mutateSession(sessionId, (s) => {
      s.report = report
      s.reportPdfKey = reportPdfKey
      s.reportState = 'done'
      s.status = 'completed'
    })
  } catch (err) {
    console.error('[Report] generation failed:', err)
    // One automatic retry (confirmed 2026-10-26, spec 0002): at most MAX_REPORT_ATTEMPTS runs per interview.
    const retry = (claimed.reportAttempts ?? 1) < MAX_REPORT_ATTEMPTS
    await mutateSession(sessionId, (s) => {
      s.reportState = retry ? 'retry_pending' : 'failed'
      s.status = retry ? 'report_retrying' : 'report_failed'
      if (retry) s.reportRetryAt = new Date(Date.now() + REPORT_RETRY_DELAY_MS).toISOString()
    })
    if (retry) {
      console.log(`[Report] session ${sessionId.slice(0, 8)}: retrying once in ${Math.round(REPORT_RETRY_DELAY_MS / 1000)} s`)
      setTimeout(() => void finalizeReport(sessionId).catch((e) => console.error('[Report] retry failed:', e)), REPORT_RETRY_DELAY_MS).unref?.()
    } else {
      void sendAlert(`Report failed for session ${sessionId.slice(0, 8)}`, [
        'A Sera report failed twice and will not be retried. The candidate was told to use the Contact form.',
        '',
        `Session: ${sessionId}`,
        `Candidate: ${claimed.firstName ?? ''} <${claimed.email ?? ''}> (${claimed.route})`,
        `Error: ${err?.message ?? err}`,
        '',
        'Per the Refund Policy, offer a refund or a new interview.',
      ])
    }
  } finally {
    workInProgress -= 1
  }
}

// What the Vapi end-of-call report means for the session. Idempotent per call.
async function processEndOfCall({ callId, sessionId: metadataSessionId, endedReason, messages }) {
  const sessionId = metadataSessionId ?? callSessions.get(callId) ?? (await store.findSessionByVapiCallId(callId))?.sessionId
  if (!sessionId) return
  roundTimers.clear(sessionId)
  speech.forget(sessionId)
  const outcome = await mutateSession(sessionId, (s) => {
    if (!s.vapi || (callId && s.vapi.callId !== callId) || s.vapi.endHandled) return null // stale call / webhook retry
    s.vapi.endHandled = true
    s.vapi.endedReason = endedReason

    const handoffAfter = s.vapi.handoffAt ? (Date.parse(s.vapi.handoffAt) - Date.parse(s.vapi.startedAt)) / 1000 : null
    const { transcripts, attributedByName } = splitRounds(messages, { hrStartSeconds: handoffAfter })
    if (!attributedByName) console.warn(`[Vapi] session ${sessionId}: no assistant names on messages — rounds split by time marks only`)

    for (const round of ['screening', 'hr', 'final']) {
      if (transcripts[round].length) s.rounds[round] = { callId, status: 'completed', transcript: transcripts[round] }
    }
    const candidateEnded = s.status === 'ended_by_candidate' || s.candidateEnded === true
    // Spec 0002: a call lost before the offers gets one free restart; anything else is reported on what was said.
    const result = decideAfterCall({ endedReason, transcripts, candidateEnded, offersReached: reachedOffers(s.vapi), restartsUsed: s.restartsUsed ?? 0 })
    s.vapi.outcome = result
    if (decideOutcome({ endedReason, transcripts, candidateEnded }) === 'dropped') {
      const last = ['final', 'hr', 'screening'].find((r) => transcripts[r].length)
      if (last) s.rounds[last].status = 'dropped'
    }
    if (result === 'incomplete') s.status = 'incomplete'
    if (result === 'restart') {
      s.status = 'restart_available'
      s.previousCalls = [...(s.previousCalls ?? []), { callId, endedReason, endedAt: new Date().toISOString() }]
      console.log(`[Vapi] session ${sessionId.slice(0, 8)}: call ended before the offers (${endedReason}); one free restart offered`)
    }
    return result
  })
  if (outcome === 'report') await finalizeReport(sessionId)
}

const MAX_RESUME_TEXT = 3000
// Two calls (check, then offers) while the candidate waits; together they must finish inside Apache's 120 s.
const RESUME_LLM_TIMEOUT_MS = 50 * 1000
const RESUME_CHECK_SCHEMA = {
  type: 'object',
  properties: {
    isResume: { type: 'boolean' },
    reason: { type: 'string' },
    candidateFirstName: { type: 'string' },
    highlight: { type: 'string' },
    field: { type: 'string' },
    resumeText: { type: 'string' },
    ...RESUME_PROFILE_PROPERTIES,
  },
  required: ['isResume', 'reason', 'candidateFirstName', 'highlight', 'field', 'resumeText', ...Object.keys(RESUME_PROFILE_PROPERTIES)],
  additionalProperties: false,
}


// Server Router
// A background task that fails must not stop the server (Node would exit on an unhandled rejection).
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandled rejection:', reason)
})

// Marketplace database: the client is created on the first marketplace request; start() only begins the
// background health check (a no op when MARKETPLACE_DATABASE_URL is unset, so health shows "db":"off").
const marketplaceDb = createMarketplaceDb()
marketplaceDb.start()
const handleMarketplace = createMarketplaceHandler({
  db: marketplaceDb,
  sendJson,
  payments: { listOrders: store.listOrders, getSession: store.getSession },
})

// What both sign ins share once the identity is known (spec 0017): Practice job, the interview this email already has,
// the student code, and the new session. `identity` is { email, name }; `typed` means the email is not proven;
// `google.name` is only a fallback for the first name. Always answers { ok, error? | login, resumed? } (never throws on a refusal).
async function openSeraSession({ identity, typed, cleanPhone, phoneVerified, route, studentCode, practiceJobId, fallbackName }) {
  const verified = { ok: true, identity }
  // Practice (spec 0016): one real job from the job feed. It is a paid New User interview of its own, so a student code
  // does not apply, and it has its own slot per email and job: it neither takes nor is blocked by the normal interview.
  let practice = null
  if (practiceJobId != null) {
    if (route !== 'visitor') return { ok: false, error: 'Practice is a New User interview. Please choose New User.' }
    const loaded = await loadPracticeJob(practiceJobId)
    if (!loaded.ok) return { ok: false, error: loaded.error }
    practice = loaded.job
  }

  // This email already has an interview (started, finished, or waiting for its restart): open THAT one,
  // so a refresh, a lost tab or a second device shows the report or the restart instead of a dead end.
  const email = verified.identity.email
  let reservation = null
  if (!isAdminEmail(email)) {
    reservation = await store.getReservation(practice ? reservationEmailFor({ email, practice }) : email)
    const existing = reservation?.sessionId ? await store.getSession(reservation.sessionId) : null
    if (existing && existing.email?.toLowerCase() === email.toLowerCase()) {
      // A typed email proves nothing, so it reopens an interview only from the number that took it.
      if (typed && existing.phone !== cleanPhone) {
        return { ok: false, error: 'This email has already been used for an interview. Use the WhatsApp number you used then, or sign in with Google.' }
      }
      return { ok: true, resumed: true, login: publicLogin(existing) }
    }
  } else if (typed) {
    return { ok: false, error: 'Please sign in with Google to use this email.' }
  }

  if (route === 'student') {
    const check = await store.checkStudentCode(studentCode)
    if (!check.valid) {
      return { ok: false, error: check.reason === 'expired' ? 'This student code has expired.' : 'No seats left or invalid student code' }
    }
    if (check.seatsLeft <= 0) return { ok: false, error: 'No seats left or invalid student code' }
  }

  const sessionId = crypto.randomUUID()
  const session = createSession({
    sessionId,
    route,
    firstName: cleanFirstName(verified.identity.name || fallbackName || 'Candidate'),
    email: verified.identity.email,
    phone: cleanPhone,
    studentCode: route === 'student' ? String(studentCode).trim().toUpperCase() : null,
    practice,
  })
  session.phoneVerified = phoneVerified
  session.emailVerified = !typed
  if (route === 'visitor') {
    const credit = await paymentCreditFor(session)
    if (credit) {
      session.payment = credit
      session.status = 'reserved'
    }
  }
  // Spec 0013 AC-3: a typed email must be able to receive mail. Skipped when the email already has a
  // reservation or a payment, so nobody loses an interview they paid for; a lookup fault lets it through.
  if (typed && !reservation && !session.payment) {
    const check = await checkTypedEmail(process.env, email)
    if (!check.ok) return { ok: false, error: EMAIL_DOMAIN_MESSAGE[check.reason] }
  }
  await store.saveSession(session)
  return { ok: true, login: publicLogin(session) }
}

const server = http.createServer(async (req, res) => {
  // CORS Preflight
  res.requestOrigin = req.headers.origin
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(req.headers.origin))
    return res.end()
  }

  // A malformed URL or Host header is a 400, never an unhandled error (that would stop the whole server).
  let url
  try {
    url = new URL(req.url, 'http://localhost')
  } catch {
    return sendJson(res, 400, { error: 'Bad request' })
  }
  const pathname = url.pathname

  // Restart on request (deploys). Each ssh session on the host has its own process id space, so a
  // deploy cannot kill a server another session started. The server exits itself instead, and the
  // deploy then starts the new one. Same credential as the Vapi webhook; scripts/deploy-sera-vapi.sh
  // calls it from the server itself and refuses while an interview is live.
  if (pathname === '/api/sera/admin/restart' && req.method === 'POST') {
    if (!verifyVapiWebhook(req.headers, process.env.VAPI_WEBHOOK_SECRET)) return sendJson(res, 401, { error: 'Unauthorized' })
    console.log('[admin] restart requested')
    // Let the answer go out, then stop gracefully: requests and a report in progress finish first.
    res.once('close', () => void gracefulStop.shutdown('admin restart'))
    sendJson(res, 200, { restarting: true, build: BUILD })
    return
  }

  // Health check
  if (pathname === '/health' || pathname === '/api/health' || pathname === '/api/sera/health') {
    // db is the cached background check ('up' | 'down' | 'off'); health never waits on the database.
    return sendJson(res, 200, { ok: true, build: BUILD, timestamp: new Date().toISOString(), db: marketplaceDb.health() })
  }

  // Marketplace (spec 0005): 503 marketplace_unavailable when the database cannot be reached.
  if (pathname.startsWith(MARKETPLACE_PREFIX)) {
    return handleMarketplace(req, res, pathname)
  }

  // Application form file upload: PUT <signed url> with the raw file as the body (see applicationUploads.js).
  if (pathname === UPLOAD_PATH && req.method === 'PUT') {
    try {
      const limited = uploadLimiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) return sendJson(res, 429, { error: 'Too many uploads. Please wait a few minutes and try again.' })
      if (!process.env.R2_SECRET_ACCESS_KEY || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_ACCOUNT_ID) {
        console.error('[forms] r2-upload is not configured, missing R2 keys')
        return sendJson(res, 503, { error: 'This service is temporarily unavailable. Please try again later.' })
      }
      const auth = authorizeUpload(url.searchParams, { secret: process.env.R2_SECRET_ACCESS_KEY })
      if (!auth.ok) return sendJson(res, auth.status, { error: auth.error })
      const buffer = await readBodyBuffer(req, auth.size)
      if (buffer.length !== auth.size) return sendJson(res, 400, { error: 'The file did not match what was announced. Please try again.' })
      await storeUpload({ s3: getS3Client(), bucket: BUCKET_NAME, key: auth.key, buffer, contentType: auth.contentType })
      return sendJson(res, 200, { success: true })
    } catch (err) {
      if (err?.statusCode === 413) return sendJson(res, 413, { error: 'The file is larger than announced' })
      console.error('[forms] upload failed:', err)
      return sendJson(res, 500, { error: 'Upload failed. Please try again.' })
    }
  }

  try {
    const hasBody = ['POST', 'PUT', 'PATCH'].includes(req.method)
    const rawBody = hasBody ? await readBody(req) : ''
    let body = {}
    if (rawBody) {
      try { body = JSON.parse(rawBody) } catch { body = {} }
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 0. Website forms: Early Builder / Early Partner applications, contact form, phone OTP,
    // application file uploads. Same handlers as the old Netlify Functions (see formEndpoints.js).
    // POST /.netlify/functions/<send-otp|verify-otp|send-contact|r2-create-upload> or /api/forms/<name>
    // ─────────────────────────────────────────────────────────────────────────────
    const formRoute = matchFormRoute(pathname)
    if (formRoute) {
      const limited = formRoute.limiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) {
        res.setHeader('Retry-After', String(limited.retryAfterSeconds))
        return sendJson(res, 429, { error: 'Too many requests. Please wait a few minutes and try again.' })
      }
      const missing = missingEnv(formRoute)
      if (missing.length) {
        console.error(`[forms] ${formRoute.name} is not configured, missing: ${missing.join(', ')}`)
        return sendJson(res, 503, { error: 'This service is temporarily unavailable. Please try again later.' })
      }
      const out = await runFormHandler(formRoute, { method: req.method, path: pathname, headers: req.headers, rawBody })
      // The handlers set their own CORS headers for Netlify; this server's policy replaces them.
      const headers = Object.fromEntries(Object.entries(out.headers).filter(([k]) => !k.toLowerCase().startsWith('access-control-')))
      res.writeHead(out.statusCode, { ...headers, ...corsHeaders(req.headers.origin) })
      return res.end(out.body)
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 1. Student Code Check
    // POST /api/sera/student-code/check
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/student-code/check') {
      const limited = codeLimiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) return sendJson(res, 429, { valid: false, reason: 'unavailable' })
      const code = String(body.code || '').trim().toUpperCase()
      if (!code) return sendJson(res, 200, { valid: false, reason: 'not_found' })

      // Check if it's a rejoin code
      if (code.startsWith('REJOIN-')) {
        const session = await store.findSessionByRejoin({ code })
        if (!session) return sendJson(res, 200, { valid: false, reason: 'not_found' })
        if (session.rejoinUsed) return sendJson(res, 200, { valid: false, reason: 'used' })
        if (Date.now() - (session.rejoinIssuedAt || 0) > 48 * 3600 * 1000) {
          return sendJson(res, 200, { valid: false, reason: 'expired' })
        }
        return sendJson(res, 200, { valid: true, kind: 'rejoin' })
      }

      // Campus Student Code
      const result = await store.checkStudentCode(code)
      return sendJson(res, 200, result)
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 2. Login
    // POST /api/sera/login
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/login') {
      const limited = loginLimiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) return sendJson(res, 429, { ok: false, error: 'Too many attempts. Please wait a few minutes and try again.' })

      const { route, google, manual, phone, msg91Token, studentCode, practiceJobId } = body
      if (route !== 'visitor' && route !== 'student') {
        return sendJson(res, 200, { ok: false, error: 'Please choose New User or Student.' })
      }
      // Spec 0020 (AC-15, AC-16): the shared field rules for what was typed. A typed email that already has an
      // interview is a stored identity, so its name and email skip the new rules (rejoin keeps working).
      {
        const typedEmail = !google && manual != null ? String(manual.email ?? '').trim().toLowerCase() : ''
        const stored = typedEmail ? await store.findSessionByEmail(typedEmail).catch(() => null) : null
        const fields = { phone: String(phone ?? ''), ...(route === 'student' && studentCode && practiceJobId == null ? { studentCode } : {}), ...(typedEmail && !stored ? { name: manual.name ?? '', email: manual.email ?? '' } : {}) }
        const checked = parseForm(seraLoginForm, fields)
        if (enforceOrLog(logOnly(), 'sera', 'login', checked)) return sendJson(res, 200, { ok: false, error: checked.message, field: checked.key })
      }

      // Identity comes from Google; without Google (`manual`), from a typed name and email that are not verified.
      const typed = !google && manual != null
      const verified = typed
        ? typedIdentity(manual, { isAdminEmail })
        : await verifyGoogleLogin(google, {
            clientId: process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '',
            allowMock: process.env.SERA_ALLOW_MOCK_LOGIN === '1', // developer machines only
            urls: { tokeninfo: process.env.GOOGLE_TOKENINFO_URL, userinfo: process.env.GOOGLE_USERINFO_URL },
          })
      if (!verified.ok) return sendJson(res, 200, { ok: false, error: verified.error })

      const cleanPhone = String(phone ?? '').replace(/\D/g, '').slice(-10)
      if (!isValidPhone(cleanPhone)) {
        return sendJson(res, 200, { ok: false, error: 'Please enter a valid 10-digit WhatsApp number.' })
      }
      // The WhatsApp OTP token is verified with MSG91 once its auth key is configured.
      const msg91Key = process.env.MSG91_AUTH_KEY
      if (msg91Key) {
        const otp = await verifyMsg91Token({ token: msg91Token, authKey: msg91Key })
        if (!otp.ok) return sendJson(res, 200, { ok: false, error: otp.error })
      } else if (!warnedNoMsg91) {
        warnedNoMsg91 = true
        console.warn('[Login] MSG91_AUTH_KEY is not set: the WhatsApp OTP token is NOT verified server-side')
      }

      return sendJson(res, 200, await openSeraSession({
        identity: verified.identity,
        typed,
        cleanPhone,
        phoneVerified: Boolean(msg91Key),
        route,
        studentCode,
        practiceJobId,
        fallbackName: google?.name,
      }))
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 2a. Sign in with only a WhatsApp number + OTP (same MSG91 widget and key as the login)
    // POST /api/sera/phone-login { phone, msg91Token }
    // Reopens the interview this number already has; never creates one. MSG91 must name this
    // exact number as the one it verified, so it refuses to run without the MSG91 key.
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/phone-login') {
      const limited = loginLimiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) return sendJson(res, 429, { ok: false, error: 'Too many attempts. Please wait a few minutes and try again.' })

      const cleanPhone = String(body.phone ?? '').replace(/\D/g, '').slice(-10)
      if (!isValidPhone(cleanPhone)) {
        return sendJson(res, 200, { ok: false, error: 'Please enter a valid 10-digit WhatsApp number.' })
      }
      const msg91Key = process.env.MSG91_AUTH_KEY
      if (!msg91Key) {
        console.error('[PhoneLogin] MSG91_AUTH_KEY is not set: sign in with a number is off')
        return sendJson(res, 200, { ok: false, error: 'Sign in with WhatsApp is unavailable right now. Please try again later.' })
      }
      const otp = await verifyMsg91Token({ token: body.msg91Token, authKey: msg91Key, url: process.env.MSG91_VERIFY_URL || undefined })
      if (!otp.ok) return sendJson(res, 200, { ok: false, error: otp.error })
      if (!msg91NumberMatches(otp.identifier, cleanPhone)) {
        // Shape only, never the number: tells a format change (no digits) apart from a real mismatch.
        const digits = String(otp.identifier ?? '').replace(/\D/g, '').length
        console.warn(`[PhoneLogin] MSG91 verified a different identifier than the number sent (${digits} digits in it)`)
        return sendJson(res, 200, { ok: false, error: "We couldn't verify this WhatsApp number. Please try again." })
      }

      const existing = await pickPhoneSession(await store.listSessions(), cleanPhone, (email) => store.getReservation(email))
      if (!existing) {
        return sendJson(res, 200, { ok: false, error: 'No interview found for this number. Choose New User or Student to start one.' })
      }
      return sendJson(res, 200, { ok: true, resumed: true, login: publicLogin(existing) })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 2a'. Sign in as the member who is already signed in on this site (spec 0017: one account for Sera and the work
    // marketplace). POST /api/sera/member-login { route, studentCode?, practiceJobId? }
    // The person is read from the marketplace session cookie, never from the body. Their WhatsApp number was
    // checked when they signed in there, and their email is proven only if they used Google. Same rules as /login after that.
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/member-login') {
      const limited = loginLimiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) return sendJson(res, 429, { ok: false, error: 'Too many attempts. Please wait a few minutes and try again.' })
      const origin = String(req.headers.origin ?? '').replace(/\/+$/, '')
      if (!siteOrigins(process.env).includes(origin) || req.headers['x-yzi-client'] !== 'web') {
        return sendJson(res, 403, { ok: false, error: 'Please reload the page and try again.' })
      }
      const { route, studentCode, practiceJobId } = body
      if (route !== 'visitor' && route !== 'student') return sendJson(res, 200, { ok: false, error: 'Please choose New User or Student.' })

      let member
      try {
        member = await handleMarketplace.identityOf(req)
      } catch {
        // The member database is off or broken: the page falls back to the old sign in card, Sera itself stays up.
        return sendJson(res, 200, { ok: false, unavailable: true, error: 'Sign in is unavailable right now. Please try again in a minute.' })
      }
      if (!member) return sendJson(res, 200, { ok: false, signedOut: true, error: 'Please sign in to continue.' })

      // The same line the typed sign in draws: an email that is not proven never opens an admin or owner email.
      const typed = !member.emailVerified
      if (typed && (isAdminEmail(member.email) || member.email.endsWith('@demo.yziworks.com'))) {
        return sendJson(res, 200, { ok: false, error: 'Please sign in with Google to use this email.' })
      }
      const cleanPhone = String(member.phone ?? '').replace(/\D/g, '').slice(-10)
      return sendJson(res, 200, await openSeraSession({
        identity: { email: member.email, name: member.name },
        typed,
        cleanPhone,
        phoneVerified: Boolean(member.phone),
        route,
        studentCode,
        practiceJobId,
        fallbackName: member.email.split('@')[0],
      }))
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 2b. Demo login — a showcase credential (no Google, no WhatsApp, no payment)
    // POST /api/sera/demo-login { code, name? }
    // Only works for a code flagged `demo` (SERA_DEMO_CODE). Each use is a real interview
    // that costs real money, so it is capped by that code's seats and by a rate limit.
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/demo-login') {
      const limited = demoLimiter.hit(clientIp(req.headers, req.socket.remoteAddress))
      if (!limited.allowed) return sendJson(res, 429, { ok: false, error: 'Too many attempts. Please wait a few minutes and try again.' })

      // Spec 0020 (AC-15): the demo name, when given, is a person's name; the code follows the code rule.
      {
        const checked = parseForm(seraLoginForm, { code: String(body.code ?? ''), ...(body.name ? { name: String(body.name) } : {}) })
        if (enforceOrLog(logOnly(), 'sera', 'demo-login', checked)) return sendJson(res, 200, { ok: false, error: checked.message, field: checked.key })
      }
      const code = String(body.code ?? '').trim().toUpperCase()
      const entry = await store.getDemoCode(code)
      if (!entry) return sendJson(res, 200, { ok: false, error: "That demo code isn't valid." })
      if (entry.expired) return sendJson(res, 200, { ok: false, error: 'This demo code has expired.' })
      if (entry.seatsLeft <= 0) return sendJson(res, 200, { ok: false, error: 'This demo code has no interviews left.' })

      const identity = demoIdentity(body.name, crypto.randomBytes(6).toString('hex'))
      const session = createSession({
        sessionId: crypto.randomUUID(),
        route: 'student',
        firstName: cleanFirstName(identity.name) || 'Demo',
        email: identity.email,
        phone: '',
        studentCode: code,
      })
      session.demo = true
      await store.saveSession(session)
      return sendJson(res, 200, { ok: true, login: publicLogin(session) })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 3. Create Upload (Direct R2 upload via JSON/base64, bypassing browser CORS)
    // POST /api/sera/create-upload OR /.netlify/functions/sera-create-upload
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/create-upload' || pathname === '/.netlify/functions/sera-create-upload') {
      if (!resumeLimiter.hit(`upload:${clientIp(req.headers, req.socket.remoteAddress)}`).allowed) {
        return sendJson(res, 429, { error: 'Too many uploads. Please wait a few minutes and try again.' })
      }
      const { filename, contentType, size, base64 } = body

      // A PDF is judged by its content (it starts with "%PDF-"), not by the name or the
      // browser's content type: real PDFs arrive as "Resume", "cv.pdf (1)" or octet-stream.
      // The stored key is a random UUID, so the name never matters.
      const buffer = typeof base64 === 'string' ? Buffer.from(base64, 'base64') : null
      if (buffer) {
        if (buffer.length > 10 * 1024 * 1024) return sendJson(res, 400, { error: 'That file is over 10 MB' })
        if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
          return sendJson(res, 400, { error: 'Only PDF resumes are accepted' })
        }
      } else if (!filename || (!contentType?.includes('pdf') && !/\.pdf$/i.test(filename))) {
        return sendJson(res, 400, { error: 'Only PDF resumes are accepted' })
      }

      const objectKey = `sera-interviews/${crypto.randomUUID()}.pdf`

      if (buffer) {
        // Direct base64 upload to Cloudflare R2 on server (zero CORS, zero ModSecurity issues)
        const s3 = getS3Client()
        await s3.send(
          new PutObjectCommand({
            Bucket: BUCKET_NAME,
            Key: objectKey,
            Body: buffer,
            ContentType: 'application/pdf',
          })
        )
        return sendJson(res, 200, { success: true, objectKey, expiresIn: 300 })
      }

      // Presigned PUT URL fallback
      const s3 = getS3Client()
      const command = new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: objectKey,
        ContentType: 'application/pdf',
      })
      const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 })
      return sendJson(res, 200, { success: true, uploadUrl, objectKey, expiresIn: 300 })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 3b. Direct Upload Proxy (Streams PDF to Cloudflare R2 on server)
    // PUT /api/sera/direct-upload OR /.netlify/functions/sera-direct-upload
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/direct-upload' || pathname === '/.netlify/functions/sera-direct-upload') {
      const key = url.searchParams.get('key')
      if (!key || !key.startsWith('sera-interviews/')) {
        return sendJson(res, 400, { error: 'Invalid attachment location' })
      }

      const buffer = await readBodyBuffer(req)
      if (!buffer || buffer.length === 0) {
        return sendJson(res, 400, { error: 'Empty file payload' })
      }

      const s3 = getS3Client()
      await s3.send(
        new PutObjectCommand({
          Bucket: BUCKET_NAME,
          Key: key,
          Body: buffer,
          ContentType: req.headers['content-type'] || 'application/pdf',
        }),
      )

      return sendJson(res, 200, { success: true, objectKey: key })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 4. Extract Resume + Generate Offers
    // POST /api/sera/extract-resume OR /.netlify/functions/sera-extract-resume
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/extract-resume' || pathname === '/.netlify/functions/sera-extract-resume') {
      const { objectKey, sessionId } = body
      if (!objectKey || !objectKey.startsWith('sera-interviews/')) {
        return sendJson(res, 400, { error: 'Invalid attachment location' })
      }
      const session = sessionId ? await store.getSession(sessionId) : null
      if (!session) return sendJson(res, 404, { error: 'Interview session not found. Please sign in again.' })
      if (session.vapi?.callId) return sendJson(res, 409, { error: 'Your interview has already started.' })
      if (session.status === 'restart_available') return sendJson(res, 409, { error: 'Your interview is ready to restart — no new resume is needed.' })
      if (!process.env.OPENAI_API_KEY) {
        console.error('[Resume] OPENAI_API_KEY is not configured')
        return sendJson(res, 500, { error: 'Unable to read that resume' })
      }
      if (!resumeLimiter.hit(`read:${clientIp(req.headers, req.socket.remoteAddress)}`).allowed) {
        return sendJson(res, 429, { error: 'Too many attempts. Please wait a few minutes and try again.' })
      }
      // Each read is two OpenAI calls: cap them per session, and one at a time (a double click or two tabs).
      if ((session.resumeReads ?? 0) >= MAX_RESUME_READS_PER_SESSION) {
        return sendJson(res, 429, { error: "You've tried several resumes already. Please sign in again to start over." })
      }
      const readLock = `resume:${session.sessionId}`
      if (inFlight.has(readLock)) return sendJson(res, 409, { error: 'Sera is already reading your resume — one moment.' })
      inFlight.add(readLock)
      try {
        let buffer
        try {
          const obj = await getS3Client().send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: objectKey }))
          buffer = await streamToBuffer(obj.Body)
        } catch (s3Err) {
          console.error(`[Resume] R2 fetch failed for ${objectKey}:`, s3Err.message)
          return sendJson(res, 500, { error: 'Unable to read that resume' })
        }

        // 1. One OpenAI read: is it a resume, plus the highlight, field and text.
        // The result is saved on the session BEFORE the offers are made, keyed by the file's hash: when only
        // the offers failed, the candidate's retry (same PDF, new upload) re-runs the offers, not this paid read.
        const fileHash = crypto.createHash('sha256').update(buffer).digest('hex')
        const cachedRead = session.resumeRead?.fileHash === fileHash ? session.resumeRead : null
        let check
        if (cachedRead) {
          console.log(`[Resume] session ${session.sessionId.slice(0, 8)}: same resume as before, reusing the read (offers only)`)
          check = { isResume: true, highlight: cachedRead.highlight, field: cachedRead.field, resumeText: cachedRead.resumeText, ...cachedRead.profile }
        } else try {
          await mutateSession(session.sessionId, (s) => {
            s.resumeReads = (s.resumeReads ?? 0) + 1
          })
          check = await generateJson({
            timeoutMs: RESUME_LLM_TIMEOUT_MS,
            schema: RESUME_CHECK_SCHEMA,
            file: { filename: objectKey.split('/').pop() || 'resume.pdf', mimeType: 'application/pdf', base64: buffer.toString('base64') },
            prompt: `You are checking an uploaded PDF before a job-interview product lets someone start a voice interview.

  Read the attached PDF. Decide if this is genuinely a resume/CV (a real person's work history, education, or skills) — not a random document, invoice, article, a scanned page with no extractable text, or a corrupted/unreadable file.

  If it IS a resume, also extract:
  - candidateFirstName: their first name if visible in the text, else an empty string
  - highlight: one natural sentence a friendly interviewer could say out loud to prove she read it — reference something SPECIFIC and real from the text (an actual role, project, skill, or achievement). Do not write a generic sentence.
  - field: their general field/domain in 2-4 words (e.g. "backend engineering", "graphic design", "sales")
  - resumeText: the resume's text content, as plain text (up to roughly ${MAX_RESUME_TEXT} characters)
${RESUME_PROFILE_INSTRUCTIONS}

  If it is NOT a resume, fill candidateFirstName, highlight, field, resumeText and brief with empty strings (level "fresher", yearsExperience null), and explain briefly in reason why (e.g. not a resume, unreadable, no extractable text).`,
          })
        } catch (err) {
          console.error('[Resume] OpenAI file read failed:', err.message)
          // Only a 400 means OpenAI could not read THIS file. A bad key, quota, outage or network
          // error is ours: say so, instead of telling the candidate to re-check a good PDF.
          if (err.status === 400) {
            return sendJson(res, 200, { valid: false, reason: "That file doesn't look like a readable PDF — mind double-checking it?" })
          }
          return sendJson(res, 500, { error: 'Sera is having a problem reading resumes right now. Please try again in a few minutes.' })
        }

        if (!check.isResume) {
          // Tell the candidate WHY (the model's first sentence), e.g. "this is a company profile",
          // instead of a bare "not a resume" they cannot act on.
          const why = String(check.reason ?? '').split(/(?<=[.!?])\s/)[0].replace(/[.!?\s]+$/, '').slice(0, 150)
          return sendJson(res, 200, {
            valid: false,
            reason: `This doesn't look like a personal resume${why ? ` — ${why.charAt(0).toLowerCase()}${why.slice(1)}` : ''}. Please upload your own CV.`,
          })
        }
        if (!check.resumeText || check.resumeText.length < 80) {
          return sendJson(res, 200, { valid: false, reason: "This PDF doesn't have enough readable text — please upload your actual resume." })
        }
        const resumeText = check.resumeText.slice(0, MAX_RESUME_TEXT)
        const profile = resumeProfile(check)
        if (!cachedRead) {
          await mutateSession(session.sessionId, (s) => {
            s.resumeRead = { fileHash, highlight: check.highlight, field: check.field, resumeText, profile, at: new Date().toISOString() }
          })
        }

        // 2. The 3 offers, from THIS resume, stored before any call exists. No canned fallback.
        let offers
        try {
          // Practice (spec 0016): the one job replaces the three offers (one job-context call; no canned fallback).
          if (session.practice) {
            offers = [
              await generatePracticeOffer(
                ({ prompt, schema }) => generateJson({ prompt, schema, timeoutMs: RESUME_LLM_TIMEOUT_MS }),
                { job: session.practice, profile, field: check.field, resumeText },
                { onAttempt: ({ attempt, ok, errors }) => !ok && console.warn(`[Practice] session ${session.sessionId.slice(0, 8)} attempt ${attempt} rejected: ${errors.join('; ')}`) },
              ),
            ]
          } else offers = await generateOffers(
            ({ prompt, schema }) => generateJson({ prompt, schema, timeoutMs: RESUME_LLM_TIMEOUT_MS }),
            { resumeText, field: check.field, highlight: check.highlight, profile },
            {
              onAttempt: ({ attempt, ok, errors }) => {
                if (!ok) console.warn(`[Offers] session ${session.sessionId.slice(0, 8)} attempt ${attempt} rejected: ${errors.join('; ')}`)
              },
            },
          )
        } catch (offerErr) {
          console.error('[Offers] generation failed:', offerErr.message)
          return sendJson(res, 500, { error: session.practice ? "We couldn't prepare your practice interview — please try again in a moment." : "We couldn't prepare your offers — please try again in a moment." })
        }

        await mutateSession(session.sessionId, (s) => {
          s.resume = { objectKey, highlight: check.highlight, field: check.field, ...profile }
          s.resumeText = resumeText
          s.offers = offers
          s.chosenOfferId = null
        })

        return sendJson(res, 200, { valid: true, highlight: check.highlight, field: check.field, offers })
      } finally {
        inFlight.delete(readLock)
      }
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 5. Razorpay Create Order
    // POST /api/sera/payment/create-order
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/payment/create-order') {
      if (!payLimiter.hit(clientIp(req.headers, req.socket.remoteAddress)).allowed) {
        return sendJson(res, 429, { ok: false, error: 'Too many attempts. Please wait a few minutes and try again.' })
      }
      // The order belongs to a signed-in session: email and phone come from it, never from the request.
      const session = body.sessionId ? await store.getSession(body.sessionId) : null
      if (!session) return sendJson(res, 400, { ok: false, error: 'Your sign-in has expired. Please refresh the page and sign in again.' })
      if (session.route !== 'visitor') return sendJson(res, 400, { ok: false, error: 'Student interviews are not paid.' })
      if (session.vapi?.callId || session.status === 'restart_available') {
        return sendJson(res, 409, { ok: false, error: 'Your interview has already started.' })
      }
      const email = session.email
      // Nobody pays for an interview they can't start (one interview per email).
      if (!isAdminEmail(email) && (await store.getReservation(reservationEmailFor(session)))) {
        return sendJson(res, 403, { ok: false, error: session.practice ? 'You have already practised for this job.' : ALREADY_USED_MESSAGE })
      }
      if (!isRazorpayConfigured()) {
        return sendJson(res, 500, { ok: false, error: 'Payment gateway is not configured' })
      }
      const keyId = process.env.RAZORPAY_KEY_ID
      const keySecret = process.env.RAZORPAY_KEY_SECRET

      // Already paid (this tab, an earlier tab, or a payment the page never confirmed): never charge twice.
      const credit = session.payment?.paymentId ? session.payment : await paymentCreditFor(session)
      if (credit) {
        await mutateSession(session.sessionId, (s) => {
          s.payment = { orderId: credit.orderId, paymentId: credit.paymentId }
          s.status = 'reserved'
        })
        return sendJson(res, 200, { ok: true, alreadyPaid: true, orderId: credit.orderId, paymentId: credit.paymentId })
      }

      // A recent unpaid order of this session is offered again (Razorpay allows retries on one order).
      const pending = session.pendingOrderId ? await store.getOrder(session.pendingOrderId) : null
      if (pending?.status === 'created' && Date.now() - Date.parse(pending.createdAt ?? 0) < ORDER_REUSE_MS) {
        return sendJson(res, 200, { ok: true, orderId: pending.orderId, amountPaise: pending.amountPaise, currency: pending.currency, keyId })
      }

      let orderData
      try {
        orderData = await createRazorpayOrder({
          keyId,
          keySecret,
          amountPaise: 24900, // ₹249 in paise (server-enforced)
          notes: { email, phone: session.phone, objectKey: session.resume?.objectKey ?? '', sessionId: session.sessionId, ...(session.practice ? { purpose: 'practice' } : {}) },
        })
      } catch (err) {
        console.error('Razorpay order creation failed:', err.status ?? err.name, err.message)
        return sendJson(res, 502, { ok: false, error: "Couldn't initiate payment. You haven't been charged — please try again." })
      }

      const meta = sanitizeMetaCookies(body.meta)
      const ip = clientIp(req.headers, req.socket.remoteAddress)
      const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 512) : null

      await store.saveOrder(orderData.id, {
        email,
        phone: session.phone,
        objectKey: session.resume?.objectKey ?? null,
        sessionId: session.sessionId,
        amountPaise: 24900,
        currency: 'INR',
        status: 'created',
        ...(meta ? { meta } : {}),
        ...(ip ? { clientIp: ip } : {}),
        ...(userAgent ? { clientUserAgent: userAgent } : {}),
        ...(session.practice ? { practiceJobId: session.practice.jobId } : {}), // a practice payment only ever counts for its own job
      })
      await mutateSession(session.sessionId, (s) => {
        s.pendingOrderId = orderData.id
      })

      return sendJson(res, 200, {
        ok: true,
        orderId: orderData.id,
        amountPaise: 24900,
        currency: 'INR',
        keyId,
      })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 6. Razorpay Verify Payment
    // POST /api/sera/payment/verify
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/payment/verify') {
      const { orderId, paymentId, signature, sessionId } = body
      const keySecret = process.env.RAZORPAY_KEY_SECRET

      if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof signature !== 'string' || !orderId || !paymentId || !keySecret) {
        return sendJson(res, 400, { ok: false, error: 'Invalid verification details' })
      }

      const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex')
      const bExpected = Buffer.from(expected)
      const bSignature = Buffer.from(signature)

      if (bExpected.length !== bSignature.length || !crypto.timingSafeEqual(bExpected, bSignature)) {
        return sendJson(res, 400, { ok: false, error: 'Payment signature mismatch' })
      }

      // Only orders this server created; a repeat verify is answered the same way and never resets `used`.
      if (!(await store.getOrder(orderId))) return sendJson(res, 400, { ok: false, error: 'Invalid verification details' })
      const { order } = await store.updateOrder(orderId, (o) => ({
        update: o.status === 'verified' ? null : { paymentId, status: 'verified', used: false },
      }))

      const session = sessionId ? await store.getSession(sessionId) : null
      if (session && order.email && session.email?.toLowerCase() === order.email.toLowerCase() && (order.practiceJobId ?? null) === (session.practice?.jobId ?? null)) {
        await mutateSession(session.sessionId, (s) => {
          s.payment = { orderId, paymentId: order.paymentId ?? paymentId }
          if (s.status === 'new') s.status = 'reserved'
        })
      }

      triggerMetaPurchaseCapi(orderId)
      return sendJson(res, 200, { ok: true, paymentId: order.paymentId ?? paymentId })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 6b. Razorpay webhook — Razorpay itself says a payment succeeded or failed (spec 0004 child)
    // POST /api/sera/payment/webhook   (signed with RAZORPAY_WEBHOOK_SECRET)
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/payment/webhook') {
      const secret = process.env.RAZORPAY_WEBHOOK_SECRET
      if (!secret) return sendJson(res, 503, { error: 'Payment webhook is not configured' })
      if (req.method !== 'POST' || !verifyWebhookSignature(rawBody, req.headers['x-razorpay-signature'], secret)) {
        console.warn('[Payment] webhook refused: bad or missing signature')
        return sendJson(res, 400, { error: 'Invalid signature' })
      }
      const orderId = body?.payload?.payment?.entity?.order_id
      // A failed write throws, answers 500, and Razorpay sends the event again.
      const { outcome } =
        typeof orderId === 'string' && /^[\w-]{1,64}$/.test(orderId)
          ? await store.updateOrder(orderId, (order) => applyPaymentEvent(order, body))
          : applyPaymentEvent(null, body)
      // Event, order and outcome only: never the payer's email, phone, card or UPI id.
      console.log(`[Payment] webhook ${String(body?.event).slice(0, 40)} order ${String(orderId).slice(0, 64)}: ${outcome}`)
      if (outcome === 'verified' || outcome === 'already_verified') triggerMetaPurchaseCapi(orderId)
      return sendJson(res, 200, { ok: true })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 7. Offers Choose — the card the candidate tapped, handed to Vinit in the SAME call
    // POST /api/sera/offers/choose
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/offers/choose') {
      const { sessionId, offerId } = body
      if (!sessionId || !offerId) return sendJson(res, 400, { ok: false, error: 'Missing sessionId or offerId' })

      const session = await store.getSession(sessionId)
      if (!session) return sendJson(res, 404, { ok: false, error: 'Session not found' })

      // Only one of the 3 stored offers; the browser never supplies offer content.
      const offer = session.offers?.find((o) => o.id === offerId)
      if (!offer) return sendJson(res, 400, { ok: false, error: 'That offer is not one of yours' })

      if (session.vapi?.handoffSent) {
        return session.chosenOfferId === offerId
          ? sendJson(res, 200, { ok: true })
          : sendJson(res, 409, { ok: false, error: 'You have already picked an offer' })
      }
      if (!session.vapi?.controlUrl || session.status !== 'live') {
        return sendJson(res, 409, { ok: false, error: 'Your interview is not live' })
      }

      const lockKey = `choose:${session.sessionId}`
      if (inFlight.has(lockKey)) return sendJson(res, 409, { ok: false, error: 'Still connecting — one moment' })
      inFlight.add(lockKey)
      try {
        const { via } = await sendOfferHandoff(session.vapi.controlUrl, offer, {
          variableValues: offerHandoffVariables(session, offer),
          waitForQuiet: () => speech.waitForQuiet(session.sessionId, { maxMs: OFFER_HANDOFF_QUIET_MAX_MS }),
        })
        console.log(`[Vapi] session ${session.sessionId}: handed to Vinit via ${via}`)
      } catch (err) {
        console.error('[Vapi] offer handoff failed:', err.message)
        return sendJson(res, 502, { ok: false, error: "We couldn't connect you to the next round. Please try again." })
      } finally {
        inFlight.delete(lockKey)
      }

      await mutateSession(session.sessionId, (s) => {
        s.chosenOfferId = offerId
        s.vapi.handoffSent = true
        s.vapi.handoffAt = new Date().toISOString()
      })
      await enterRound(session.sessionId, 'hr') // Vinit's clock: nearly-up / up notes follow
      return sendJson(res, 200, { ok: true })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 8. Start Call — ONE Vapi squad call for the whole interview (Sera → Vinit → Sonia)
    // POST /api/sera/start-call OR /.netlify/functions/sera-start-call
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/start-call' || pathname === '/.netlify/functions/sera-start-call') {
      const { sessionId, paymentId } = body

      const session = sessionId ? await store.getSession(sessionId) : null
      if (!session) return sendJson(res, 404, { error: 'Interview session not found. Please log in again.' })

      const email = session.email
      if (typeof email !== 'string' || !email.includes('@')) {
        return sendJson(res, 400, { error: 'A valid Google account is required' })
      }
      // The resume location and the offers come from the session, saved when the
      // resume check passed — a bad PDF never gets this far.
      const objectKey = session.resume?.objectKey
      if (typeof objectKey !== 'string' || !objectKey.startsWith('sera-interviews/')) {
        return sendJson(res, 400, { error: 'Invalid attachment location' })
      }
      if (!Array.isArray(session.offers) || session.offers.length !== (session.practice ? 1 : 3)) {
        return sendJson(res, 400, { error: 'Your offers are not ready — please upload your resume again.' })
      }
      // Spec 0002: the call was lost before the offers, so this interview may start ONE more call. Its
      // slot, payment and seat were taken by the first call and stay taken: nothing is checked or charged again.
      const restart = session.status === 'restart_available' && session.vapi?.endHandled === true && (session.restartsUsed ?? 0) < MAX_RESTARTS
      if (session.vapi?.callId && !restart) return sendJson(res, 409, { error: 'Your interview has already started.' })

      // Nothing is reserved, charged or consumed if the service can't run.
      try {
        getVapiConfig()
      } catch (err) {
        console.error('[Vapi]', err.message)
        return sendJson(res, 500, { error: 'Interview service is not configured' })
      }

      const slot = reservationEmailFor(session) // the email, or for a practice its own slot (spec 0016)
      const lockKey = `start:${session.sessionId}`
      if (inFlight.has(lockKey)) return sendJson(res, 409, { error: 'Your interview is already starting.' })
      inFlight.add(lockKey)

      const admin = isAdminEmail(email)
      let reserved = false
      let seatConsumedFor = null
      try {
        let order = null
        if (restart && !admin) {
          const reservation = await store.getReservation(slot)
          if (reservation?.sessionId !== session.sessionId) return sendJson(res, 403, { error: 'already-used', message: ALREADY_USED_MESSAGE })
        } else if (!admin) {
          // New User: a verified, unused payment for THIS email. A retry after a failed
          // start reuses the same payment — it is only marked used once the call exists.
          // A payment the page never confirmed (lost tab, refresh) is found by email.
          if (session.route === 'visitor') {
            const pid = paymentId || session.payment?.paymentId || (await paymentCreditFor(session))?.paymentId
            if (!pid) return sendJson(res, 403, { error: 'payment-required', message: 'A verified payment is required to start.' })
            order = await store.findOrderByPaymentId(pid)
            if (!order || order.status !== 'verified' || (order.email && order.email.toLowerCase() !== email.toLowerCase()) || (order.practiceJobId ?? null) !== (session.practice?.jobId ?? null)) {
              return sendJson(res, 403, { error: 'unverified-payment', message: 'Payment verification failed.' })
            }
            if (order.used) return sendJson(res, 403, { error: 'payment-used', message: 'This payment has already been used.' })
          } else {
            const seat = await store.checkStudentCode(session.studentCode)
            if (!seat.valid || seat.seatsLeft <= 0) {
              return sendJson(res, 403, { error: 'no-seats', message: 'No interview seats remaining for this code.' })
            }
          }

          // One interview per email. Reserved BEFORE the call is created.
          reserved = await store.reserveInterview(slot, { sessionId: session.sessionId })
          if (!reserved) return sendJson(res, 403, { error: 'already-used', message: session.practice ? 'You have already practised for this job.' : ALREADY_USED_MESSAGE })

          if (session.route === 'student') {
            const seatRes = await store.consumeStudentSeat(session.studentCode)
            if (!seatRes.success) {
              await store.releaseReservation(slot)
              reserved = false
              return sendJson(res, 403, { error: 'no-seats', message: 'No interview seats remaining for this code.' })
            }
            seatConsumedFor = session.studentCode
            await store.updateReservation(slot, { seatConsumedFor }) // lets recovery refund the seat if the server dies before the call exists
          }
        }

        let call
        try {
          call = await createVapiCall(session, { objectKey })
        } catch (err) {
          console.error('[Vapi] call creation failed:', err.message, err.body || '')
          if (reserved) await store.releaseReservation(slot)
          if (seatConsumedFor) await store.refundStudentSeat(seatConsumedFor)
          return sendJson(res, err instanceof VapiNotConfiguredError ? 500 : 502, {
            error: err instanceof VapiNotConfiguredError ? 'Interview service is not configured' : 'Unable to start the interview — please try again',
          })
        }

        await mutateSession(session.sessionId, (s) => {
          const previous = s.vapi
          s.vapi = {
            callId: call.callId,
            controlUrl: call.controlUrl, // server only — never sent to the browser
            startedAt: new Date().toISOString(),
            admin,
            paymentOrderId: restart ? (previous?.paymentOrderId ?? null) : (order?.orderId ?? null),
            seatConsumedFor: restart ? (previous?.seatConsumedFor ?? null) : seatConsumedFor,
            handoffSent: false,
            round: 'screening',
            ...(restart ? { restart: true } : {}),
          }
          if (restart) {
            s.restartsUsed = (s.restartsUsed ?? 0) + 1
            s.candidateEnded = false
            s.chosenOfferId = null
            s.rounds.hr = { callId: null, status: 'pending', transcript: null }
            s.rounds.final = { callId: null, status: 'pending', transcript: null }
          }
          s.rounds.screening = { callId: call.callId, status: 'live', transcript: null }
          s.status = 'live'
        })
        if (restart) console.log(`[Vapi] session ${session.sessionId.slice(0, 8)}: restarted after a lost call`)
        callSessions.set(call.callId, session.sessionId)
        if (reserved || (restart && !admin)) await store.updateReservation(slot, { status: 'started', callId: call.callId })
        if (order) await store.saveOrder(order.orderId, { used: true, usedBySessionId: session.sessionId, usedAt: new Date().toISOString() })

        return sendJson(res, 200, { success: true, sessionId: session.sessionId, callId: call.callId, webCallUrl: call.webCallUrl })
      } finally {
        inFlight.delete(lockKey)
      }
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 9. Release Reservation — a call that stalled in its first 90 s doesn't use up the interview
    // POST /api/sera/release-reservation OR /.netlify/functions/sera-release-reservation
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/release-reservation' || pathname === '/.netlify/functions/sera-release-reservation') {
      const { sessionId } = body
      let released = false
      if (sessionId) {
        released = (await mutateSession(sessionId, (s) => forgiveEarlyStall(s))) === true
        if (released) roundTimers.clear(sessionId)
      }
      return sendJson(res, 200, { released })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 10. Session End
    // POST /api/sera/session/end
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/session/end') {
      const { sessionId } = body
      const session = await store.getSession(sessionId)
      if (session) {
        roundTimers.clear(session.sessionId)
        await mutateSession(session.sessionId, (s) => {
          if (s.report) return
          s.status = 'ended_by_candidate'
          s.candidateEnded = true
        })
      }
      return sendJson(res, 200, { ok: true })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 10b. Get Session Details
    // GET /api/sera/session?sessionId=... OR POST /api/sera/session/get
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/session' || pathname === '/api/sera/session/get') {
      const sessionId = url.searchParams.get('sessionId') || body.sessionId
      const session = await store.getSession(sessionId)
      if (!session) return sendJson(res, 404, { error: 'Session not found' })
      return sendJson(res, 200, toPublicSession(session))
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 11. Session Connection Lost
    // POST /api/sera/session/lost
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/session/lost') {
      // Only a note for the logs now. What a lost call means (one free restart, or the report on what was said)
      // is decided from Vapi's end-of-call report (spec 0002); a page saying "lost" must not change the session,
      // and no rejoin code is issued (a squad call cannot be rejoined part way).
      const { sessionId, round } = body
      const session = await store.getSession(sessionId)
      if (!session) return sendJson(res, 200, { ok: false, rejoinIssued: false })
      await mutateSession(session.sessionId, (s) => {
        s.clientLost = { round: typeof round === 'string' ? round.slice(0, 20) : null, at: new Date().toISOString() }
      })
      return sendJson(res, 200, { ok: true, rejoinIssued: false })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 12. Rejoin
    // POST /api/sera/rejoin
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/rejoin') {
      const { token, code, email, phone } = body
      const session = await store.findSessionByRejoin({ token, code })

      if (!session) return sendJson(res, 200, { ok: false, reason: 'invalid' })
      if (session.rejoinUsed) return sendJson(res, 200, { ok: false, reason: 'used' })
      if (Date.now() - (session.rejoinIssuedAt || 0) > 48 * 3600 * 1000) {
        return sendJson(res, 200, { ok: false, reason: 'expired' })
      }

      if (email && session.email.toLowerCase() !== email.toLowerCase()) {
        return sendJson(res, 200, { ok: false, reason: 'mismatch' })
      }

      session.rejoinUsed = true
      session.status = 'reserved'
      await store.saveSession(session)

      return sendJson(res, 200, {
        ok: true,
        session: toPublicSession(session),
        round: session.rejoinRound || 'screening',
      })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 12b. Diagnostics — is every dependency of the interview actually reachable?
    // GET|POST /api/sera/diagnostics, with `Authorization: Bearer <VAPI_WEBHOOK_SECRET>`.
    // Config booleans and live checks only; never a key or any candidate data.
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/diagnostics') {
      if (!verifyVapiWebhook(req.headers, process.env.VAPI_WEBHOOK_SECRET)) {
        return sendJson(res, 401, { error: 'Unauthorized' })
      }
      const timed = async (fn) => {
        try {
          return await fn()
        } catch (err) {
          return { ok: false, error: String(err?.status ?? err?.name ?? 'error') }
        }
      }
      const openai = await timed(async () => {
        const key = process.env.OPENAI_API_KEY
        if (!key) return { ok: false, error: 'OPENAI_API_KEY is not set' }
        const r = await fetch(`${process.env.OPENAI_API_BASE || 'https://api.openai.com'}/v1/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) })
        return { ok: r.ok, status: r.status, keyLength: key.length }
      })
      const r2 = await timed(async () => {
        await getS3Client().send(new ListObjectsV2Command({ Bucket: BUCKET_NAME, MaxKeys: 1 }))
        return { ok: true }
      })
      return sendJson(res, 200, {
        ok: openai.ok && r2.ok,
        openai,
        r2,
        vapi: {
          publicKey: Boolean(process.env.VAPI_PUBLIC_KEY),
          squadId: Boolean(process.env.VAPI_SQUAD_ID),
          webhookSecret: Boolean(process.env.VAPI_WEBHOOK_SECRET),
          privateKey: Boolean(process.env.VAPI_PRIVATE_KEY), // read back finished calls after a restart
        },
        razorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        razorpayWebhook: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
        metaCapi: Boolean(process.env.META_CAPI_ACCESS_TOKEN),
        login: { googleClientId: Boolean(process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID), msg91Verification: Boolean(process.env.MSG91_AUTH_KEY) },
        demoCode: Boolean(process.env.SERA_DEMO_CODE),
        forms: formsStatus(),
      })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 13. Vapi webhook — the ONLY place the report (and its PDF) is ever generated
    // POST /api/sera/vapi-webhook   (Vapi "Server URL", with VAPI_WEBHOOK_SECRET as the credential)
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/vapi-webhook') {
      if (!verifyVapiWebhook(req.headers, process.env.VAPI_WEBHOOK_SECRET)) {
        // Which way it failed, never the values: a wrong token here means Vapi's Bearer credential
        // differs from VAPI_WEBHOOK_SECRET; "no credential" means it is not attached to this server URL.
        const sent = req.headers.authorization || req.headers['x-vapi-secret']
        console.warn(`[Vapi] webhook refused: ${!process.env.VAPI_WEBHOOK_SECRET ? 'VAPI_WEBHOOK_SECRET is not set' : sent ? 'credential does not match VAPI_WEBHOOK_SECRET' : 'no Authorization header'}`)
        return sendJson(res, 401, { error: 'Invalid webhook credential' })
      }

      // show_offers must be answered (well inside Vapi's 20 s) or Sera hangs on the tool.
      // No handoff here: the page shows the cards, and the handoff follows the card tap.
      if (body?.message?.type === 'tool-calls') {
        const message = body.message
        if (isShowOffersMessage(message)) {
          try {
            const call = message.call ?? {}
            const sessionId = sessionIdFromCall(call) ?? (await store.findSessionByVapiCallId(call.id))?.sessionId
            if (sessionId) {
              await mutateSession(sessionId, (s) => {
                if (s.vapi && !s.vapi.offersShownAt) s.vapi.offersShownAt = new Date().toISOString()
              })
            }
          } catch (err) {
            console.error('[Vapi] could not record show_offers:', err.message)
          }
        }
        return sendJson(res, 200, buildToolCallResults(message) ?? {})
      }

      const ended = parseEndOfCall(body)
      if (!ended) {
        // assistant.started / speech-update / conversation-update: which round is speaking now.
        // Answer first; the work happens in the background.
        void noteRoundSignal(body?.message).catch((err) => console.error('[Vapi] round signal failed:', err.message))
        return sendJson(res, 200, { received: true })
      }

      // Answer at once; the report takes a while and Vapi would retry a slow reply.
      processEndOfCall(ended).catch((err) => console.error('[Vapi] end-of-call processing failed:', err))
      return sendJson(res, 200, { received: true })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 14. Get Report — read only, no LLM. The browser polls this.
    // POST /api/sera/get-report OR /.netlify/functions/sera-get-report
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/get-report' || pathname === '/.netlify/functions/sera-get-report') {
      const { sessionId } = body
      const session = sessionId ? await store.getSession(sessionId) : null
      if (!session) return sendJson(res, 200, { ready: false })

      if (session.report) return sendJson(res, 200, { ready: true, report: session.report })
      // The call was lost before the offers: the page offers the one free restart (spec 0002).
      if (session.status === 'restart_available') return sendJson(res, 200, { ready: true, restart: true })

      const stuck = session.reportState === 'running' && Date.now() - Date.parse(session.reportStartedAt) > REPORT_STALE_MS
      if (session.status === 'incomplete' || session.status === 'report_failed' || stuck) {
        // `reason` tells the page which honest message to show: the candidate said nothing, or our report failed.
        return sendJson(res, 200, { ready: true, incomplete: true, reason: session.status === 'incomplete' ? 'silent' : 'failed' })
      }
      return sendJson(res, 200, { ready: false })
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 15. Download Report PDF
    // POST /api/sera/report/download
    // ─────────────────────────────────────────────────────────────────────────────
    if (pathname === '/api/sera/report/download') {
      const { sessionId } = body
      const session = await store.getSession(sessionId)

      if (!session || !session.report) {
        return sendJson(res, 404, { ok: false, error: 'Report is not ready yet' })
      }

      const s3 = getS3Client()
      // The PDF render or upload failed when the report was built: render it now from the stored report
      // (no language model call), instead of signing a link to a file that does not exist.
      if (!session.reportPdfKey) {
        try {
          const key = `sera-reports/${session.sessionId}.pdf`
          const pdfBytes = await renderReportPdfOnServer(session.report)
          await s3.send(new PutObjectCommand({ Bucket: BUCKET_NAME, Key: key, Body: Buffer.from(pdfBytes), ContentType: 'application/pdf' }))
          await mutateSession(session.sessionId, (s) => {
            s.reportPdfKey = key
          })
          session.reportPdfKey = key
        } catch (err) {
          console.error('[Report] PDF render on download failed:', err.message)
          return sendJson(res, 503, { ok: false, error: "We couldn't prepare your PDF just now. Your report is safe — please try again in a minute." })
        }
      }
      const reportKey = session.reportPdfKey
      const command = new GetObjectCommand({ Bucket: BUCKET_NAME, Key: reportKey })
      const downloadUrl = await getSignedUrl(s3, command, { expiresIn: 3600 })

      const filename = `Sera-Report-${session.firstName || 'Candidate'}-${new Date().toISOString().slice(0, 10)}.pdf`
      return sendJson(res, 200, { ok: true, url: downloadUrl, filename })
    }

    // Fallthrough: 404 Not Found
    return sendJson(res, 404, { error: 'Endpoint not found', path: pathname })
  } catch (err) {
    console.error(`API Error on ${pathname}:`, err)
    if (err?.statusCode === 413) return sendJson(res, 413, { error: 'Payload too large' })
    return sendJson(res, 500, { error: err.message || 'Internal server error' })
  }
})

// Graceful stop on SIGTERM, SIGINT and the admin restart; an unexpected crash is logged and exits with 1
// so the watchdog (server/supervise.mjs) starts a clean process.
const gracefulStop = createShutdown({ server, isBusy: () => workInProgress > 0 })
installProcessHandlers({ shutdown: gracefulStop.shutdown })

// After any restart: re-arm the round timers, catch up calls that ended while we were down, retry a report
// that was cut short once, and release a slot taken just before a crash (server/recovery.js).
const recovery = createRecovery({
  store,
  roundTimers,
  roundSeconds: ROUND_SECONDS,
  hasVapiKey: () => Boolean(process.env.VAPI_PRIVATE_KEY?.trim()),
  getCall,
  callToEndOfCall,
  processEndOfCall,
  finalizeReport,
  mutateSession,
})

server.listen(PORT, HOST, () => {
  console.log(`YZI Works Sera Backend Server listening on http://${HOST}:${PORT}`)
  recovery.start()
  // Spec 0016: keep the job feed (other job boards) up to date. Off with FEED_SYNC=off, and off in the test servers
  // (SERA_SKIP_DOTENV) unless FEED_SYNC=on. It can only touch the marketplace database, never Sera.
  if (process.env.MARKETPLACE_DATABASE_URL && process.env.FEED_SYNC !== 'off' && (process.env.SERA_SKIP_DOTENV !== '1' || process.env.FEED_SYNC === 'on')) {
    createFeedSync({ getPrisma: () => marketplaceDb.getClient() }).start()
  }
})
