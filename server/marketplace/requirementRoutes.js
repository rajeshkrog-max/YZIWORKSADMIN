// A business's own requirements (spec 0012 calls 9, 10). Approved businesses only.
import { JD_LIMITS } from '../../netlify/lib/marketplace/jdDraft.js'
import { generateDraftFromInput } from '../../netlify/lib/openai.js'
import { draftForEmployer } from '../db/employerIntake.js'
import { MarketplaceError } from '../db/errors.js'
import { listOwnRequirements, submitRequirement } from '../db/requirements.js'
import { sendPush } from '../push.js'
import { HOUR, MINUTE, limiter, signedIn } from './guards.js'
import { readJson, readRaw } from './http.js'

const reads = limiter(120, MINUTE)
const submits = limiter(10, HOUR)
const drafts = limiter(20, HOUR)

// Spec 0014: at most 2 JDs read for businesses at once on this server (each holds a file in memory).
let inFlight = 0
const MAX_IN_FLIGHT = 2
const PASTE_BYTES = 256 * 1024

export const REQUIREMENT_ROUTES = [
  {
    // Fill the requirement form from a JD file or pasted text (spec 0014). Signed in, approved businesses only.
    method: 'POST',
    path: '/api/marketplace/me/requirements/draft',
    async handler(ctx) {
      signedIn(ctx)
      drafts(ctx.viewer.userId)
      if (Number(ctx.req.headers['content-length'] ?? 0) > JD_LIMITS.maxBytes) throw new MarketplaceError(413, { error: 'too_large' })
      if (inFlight >= MAX_IN_FLIGHT) throw new MarketplaceError(429, { error: 'rate_limited', message: 'Other JDs are being read right now. Please try again in a minute.' })
      inFlight++
      try {
        const isPaste = String(ctx.req.headers['content-type'] ?? '').startsWith('text/plain')
        const upload = isPaste
          ? { text: (await readRaw(ctx.req, PASTE_BYTES, 'too_large')).toString('utf8') }
          : { buffer: await readRaw(ctx.req, JD_LIMITS.maxBytes, 'too_large'), fileName: ctx.req.headers['x-file-name'] }
        const llmCall = ctx.llmCall ?? ((args) => generateDraftFromInput({ ...args, timeoutMs: 90000 }))
        ctx.send(200, await draftForEmployer(ctx.prisma, ctx.viewer, upload, { storage: ctx.storage, llmCall }))
      } finally {
        inFlight--
      }
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me/requirements',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await listOwnRequirements(ctx.prisma, ctx.viewer, { cursor: ctx.url.searchParams.get('cursor') || undefined }))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/me/requirements',
    async handler(ctx) {
      signedIn(ctx)
      submits(ctx.viewer.userId)
      const requirement = await submitRequirement(ctx.prisma, ctx.viewer, await readJson(ctx.req))
      void sendPush({ title: 'New hiring requirement', body: String(requirement?.title ?? '').slice(0, 80), url: '/recruitment/jobs', tag: 'requirement' })
      ctx.send(201, { requirement })
    },
  },
]
