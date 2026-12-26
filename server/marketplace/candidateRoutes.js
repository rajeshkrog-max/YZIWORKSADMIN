// Candidate routes for spec 0008: the profile, consents and the public tag lists. Later slices add
// My Work, matches and the résumé here. Same ctx as routes.js; the router has run the Origin check.
import { createRateLimiter } from './deps.js'
import { readJson, readRaw, sendDownload } from './http.js'
import { UNDER_18_MESSAGE } from '../../netlify/lib/marketplace/consentText.js'
import { MarketplaceError } from '../db/errors.js'
import { getOwnProfile, saveProfile, setConsent } from '../db/candidateProfile.js'
import { listPublicTags } from '../db/publicTags.js'
import { listCitiesByState, listStates, lookupPin } from '../db/locations.js'
import { listOwn } from '../db/applications.js'
import { RESUME_MAX_BYTES, getApplicantResume, getOwnResume, removeResume, uploadResume } from '../db/resumes.js'
import { listForSignedIn, matchContextFor } from '../db/signedInJobs.js'
import { setApplicationStatus } from '../db/hrApplications.js'
import { STATUS_LABELS } from '../../netlify/lib/marketplace/matchRules.js'
import { applicationMoveForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

/** A header the browser sent percent encoded (a file name may hold any letter). Bad encoding → nothing. */
function decodedHeader(value) {
  try {
    return value ? decodeURIComponent(String(value)) : null
  } catch {
    return null
  }
}

const limits = {
  reads: createRateLimiter({ windowMs: 60 * 1000, max: 120 }),
  writes: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 30 }),
  hrMoves: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 120 }),
  resumeUploads: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 10 }),
  hrResumes: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 60 }),
}

/** One row of My applications (AC-17). */
function myApplication(a) {
  const job = a.opportunity
  return {
    id: a.id,
    status: a.status,
    label: STATUS_LABELS[a.status] ?? a.status,
    date: a.candidateAppliedAt ?? a.submittedToEmployerAt ?? a.createdAt,
    job: job ? { ref: job.ref, slug: job.slug, title: job.title, company: job.company, listed: Boolean(job.listed), expired: Boolean(job.expired) } : null,
  }
}
const tooMany = () => new MarketplaceError(429, { error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes and try again.' })
function hit(limiter, key) {
  if (!limiter.hit(key).allowed) throw tooMany()
}
function signedIn(ctx) {
  if (!ctx.viewer.userId) throw new MarketplaceError(401, { error: 'sign_in_required' })
}
/** Under 18 answers carry the words the page shows (spec 0007). */
async function withAgeWords(work) {
  try {
    return await work()
  } catch (err) {
    if (err instanceof MarketplaceError && err.body?.error === 'age_rule') throw new MarketplaceError(422, { error: 'age_rule', message: UNDER_18_MESSAGE })
    throw err
  }
}

export const CANDIDATE_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/locations/states',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, { states: listStates() })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/locations\/pins\/([^/]+)$/,
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, await lookupPin(ctx.prisma, decodeURIComponent(ctx.params[0])))
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/tags',
    async handler(ctx) {
      hit(limits.reads, ctx.ip)
      const p = ctx.url.searchParams
      const state = p.get('state')
      if (p.get('kind') === 'city' && state && p.get('scope') !== 'jobs') {
        const items = await listCitiesByState(ctx.prisma, state, { q: p.get('q') ?? '', limit: p.get('limit') ?? 1000 })
        return ctx.send(200, { items })
      }
      const items = await listPublicTags(ctx.prisma, ctx.viewer, { kind: p.get('kind'), q: p.get('q'), limit: p.get('limit'), scope: p.get('scope') })
      if (!items) throw new MarketplaceError(400, { error: 'invalid', field: 'kind' })
      ctx.send(200, { items })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me/profile',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.reads, ctx.viewer.userId)
      ctx.send(200, await getOwnProfile(ctx.prisma, ctx.viewer))
    },
  },
  {
    method: 'PUT',
    path: '/api/marketplace/me/profile',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.writes, ctx.viewer.userId)
      const body = await readJson(ctx.req)
      ctx.send(200, await withAgeWords(() => saveProfile(ctx.prisma, ctx.viewer, body)))
    },
  },
  {
    method: 'PUT',
    path: '/api/marketplace/me/consents',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.writes, ctx.viewer.userId)
      const body = await readJson(ctx.req)
      ctx.send(200, await setConsent(ctx.prisma, ctx.viewer, { purpose: body.purpose, granted: body.granted }))
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me/applications',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.reads, ctx.viewer.userId)
      const page = await listOwn(ctx.prisma, ctx.viewer, { cursor: ctx.url.searchParams.get('cursor') ?? undefined })
      ctx.send(200, { items: page.items.map(myApplication), nextCursor: page.nextCursor })
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/marketplace\/hr\/applications\/([0-9a-fA-F-]{36})$/,
    async handler(ctx) {
      hit(limits.hrMoves, ctx.viewer.userId)
      const body = await readJson(ctx.req)
      marketplaceFields(applicationMoveForm, body) // spec 0020 (AC-9, AC-11)
      ctx.send(200, { application: await setApplicationStatus(ctx.prisma, ctx.viewer, { id: ctx.params[0], version: body.version, status: body.status, reason: body.reason, interviewAt: body.interviewAt }) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me/matches',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.reads, ctx.viewer.userId)
      const limit = Math.min(Math.max(Number.parseInt(ctx.url.searchParams.get('limit'), 10) || 6, 1), 20)
      const m = await matchContextFor(ctx.prisma, ctx.viewer)
      if (m.state !== 'ok') return ctx.send(200, { state: m.state, missing: m.missing, items: [] })
      const page = await listForSignedIn(ctx.prisma, ctx.viewer, { limit, match: m.match })
      ctx.send(200, { state: 'ok', missing: [], items: page.items })
    },
  },
  {
    method: 'PUT',
    path: '/api/marketplace/me/resume',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.resumeUploads, ctx.viewer.userId)
      const buffer = await readRaw(ctx.req, RESUME_MAX_BYTES, 'too_large')
      const fileName = decodedHeader(ctx.req.headers['x-file-name'])
      ctx.send(200, { resume: await uploadResume(ctx.prisma, ctx.viewer, { buffer, fileName, storage: ctx.storage }) })
    },
  },
  {
    method: 'DELETE',
    path: '/api/marketplace/me/resume',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.writes, ctx.viewer.userId)
      await removeResume(ctx.prisma, ctx.viewer, { storage: ctx.storage })
      ctx.send(200, { ok: true })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me/resume',
    async handler(ctx) {
      signedIn(ctx)
      hit(limits.reads, ctx.viewer.userId)
      const file = await getOwnResume(ctx.prisma, ctx.viewer, { storage: ctx.storage })
      sendDownload(ctx.res, { body: file.body, fileName: file.fileName, contentType: 'application/pdf' })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/applications\/([0-9a-fA-F-]{36})\/resume$/,
    async handler(ctx) {
      hit(limits.hrResumes, ctx.viewer.userId)
      const file = await getApplicantResume(ctx.prisma, ctx.viewer, ctx.params[0], { storage: ctx.storage })
      sendDownload(ctx.res, { body: file.body, fileName: file.fileName, contentType: 'application/pdf' })
    },
  },
]
