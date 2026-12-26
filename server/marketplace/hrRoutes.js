// HR routes for spec 0009: requirement intake, job status moves, history, applications across jobs and
// Needs attention. The router has already answered 401/403 for /hr/ paths without HR rights.
import { createRateLimiter } from './deps.js'
import { readJson, readRaw, sendDownload } from './http.js'
import { JD_LIMITS } from '../../netlify/lib/marketplace/jdDraft.js'
import { generateDraftFromInput } from '../../netlify/lib/openai.js'
import { MarketplaceError } from '../db/errors.js'
import { draftFromJd, getJdFile, searchEmployers } from '../db/intake.js'
import { attentionCounts, changeJobStatus, getApplicationForHr, jobHistory, listApplicationsForHr } from '../db/hrManage.js'
import { reasonForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const limits = {
  intakeIp: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 60 }), // spec 0010: an office shares one IP
  status: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 120 }),
  downloads: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 60 }),
  reads: createRateLimiter({ windowMs: 60 * 1000, max: 120 }),
}
const tooMany = () => new MarketplaceError(429, { error: 'rate_limited', message: 'Too many requests. Please wait a little and try again.' })
function hit(limiter, key) {
  if (!limiter.hit(key).allowed) throw tooMany()
}

// AC-9: at most 3 drafts read by the model at once on this server (each holds a file in memory).
let inFlight = 0
const MAX_IN_FLIGHT = 3
const PASTE_BYTES = 256 * 1024

export const HR_ROUTES = [
  {
    method: 'POST',
    path: '/api/marketplace/hr/intake/draft',
    async handler(ctx) {
      hit(limits.intakeIp, ctx.ip)
      const declared = Number(ctx.req.headers['content-length'] ?? 0)
      if (declared > JD_LIMITS.maxBytes) throw new MarketplaceError(413, { error: 'too_large' })
      if (inFlight >= MAX_IN_FLIGHT) throw new MarketplaceError(429, { error: 'rate_limited', message: 'Other JDs are being read right now. Please try again in a minute.' })
      inFlight++
      try {
        const isPaste = String(ctx.req.headers['content-type'] ?? '').startsWith('text/plain')
        const upload = isPaste
          ? { text: (await readRaw(ctx.req, PASTE_BYTES, 'too_large')).toString('utf8') }
          : { buffer: await readRaw(ctx.req, JD_LIMITS.maxBytes, 'too_large'), fileName: ctx.req.headers['x-file-name'] }
        const llmCall = ctx.llmCall ?? ((args) => generateDraftFromInput({ ...args, timeoutMs: 90000 }))
        ctx.send(200, await draftFromJd(ctx.prisma, ctx.viewer, upload, { storage: ctx.storage, llmCall }))
      } finally {
        inFlight--
      }
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/intake\/files\/([0-9a-fA-F-]{36})$/,
    async handler(ctx) {
      hit(limits.downloads, ctx.viewer.userId)
      const file = await getJdFile(ctx.prisma, ctx.viewer, ctx.params[0], { storage: ctx.storage })
      sendDownload(ctx.res, { body: file.body, fileName: file.fileName, contentType: 'application/octet-stream' })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/employers',
    async handler(ctx) {
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, { items: await searchEmployers(ctx.prisma, ctx.viewer, ctx.url.searchParams.get('q')) })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)\/status$/,
    async handler(ctx) {
      hit(limits.status, ctx.viewer.userId)
      const body = await readJson(ctx.req)
      marketplaceFields(reasonForm(500), body) // spec 0020 (AC-9)
      ctx.send(200, { job: await changeJobStatus(ctx.prisma, ctx.viewer, { ref: Number(ctx.params[0]), version: body.version, to: body.to, reason: body.reason }) })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)\/history$/,
    async handler(ctx) {
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, await jobHistory(ctx.prisma, ctx.viewer, { ref: Number(ctx.params[0]), cursor: ctx.url.searchParams.get('cursor') ?? undefined }))
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/applications',
    async handler(ctx) {
      hit(limits.reads, ctx.viewer.userId)
      const p = ctx.url.searchParams
      const get = (k) => p.get(k) ?? undefined
      ctx.send(200, await listApplicationsForHr(ctx.prisma, ctx.viewer, { cursor: get('cursor'), status: get('status'), ref: get('ref'), from: get('from'), to: get('to'), q: get('q'), stale: get('stale') }))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/applications\/([0-9a-fA-F-]{36})$/,
    async handler(ctx) {
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, { application: await getApplicationForHr(ctx.prisma, ctx.viewer, ctx.params[0]) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/attention',
    async handler(ctx) {
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, await attentionCounts(ctx.prisma, ctx.viewer))
    },
  },
]
