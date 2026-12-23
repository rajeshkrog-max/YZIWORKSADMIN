// Matching, the people view and introductions (scope 35, 34, spec 0012 call 14). Admins and owners only.
import { suggest } from '../db/applications.js'
import { listIntroductions, listPeople, rankPeopleForJob } from '../db/matching.js'
import { HOUR, MINUTE, adminOnly, limiter } from './guards.js'
import { readJson } from './http.js'
import { shortlistForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const reads = limiter(120, MINUTE)
const writes = limiter(120, HOUR)

export const MATCHING_ROUTES = [
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)\/matches$/,
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await rankPeopleForJob(ctx.prisma, ctx.viewer, { ref: ctx.params[0] }))
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)\/shortlist$/,
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      const job = await ctx.prisma.opportunity.findUnique({ where: { ref: Number(ctx.params[0]) }, select: { id: true } })
      if (!job) return ctx.send(404, { error: 'not_found' })
      marketplaceFields(shortlistForm, body) // spec 0020 (AC-9)
      const row = await suggest(ctx.prisma, ctx.viewer, { opportunityId: job.id, candidateProfileId: body.candidateProfileId, matchReason: body.matchReason })
      ctx.send(201, { application: { id: row.id, status: row.status } })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/people',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      const p = ctx.url.searchParams
      ctx.send(200, await listPeople(ctx.prisma, ctx.viewer, { availability: p.get('availability') || undefined, stale: p.get('stale') || undefined, cursor: p.get('cursor') || undefined }))
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/introductions',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await listIntroductions(ctx.prisma, ctx.viewer, { cursor: ctx.url.searchParams.get('cursor') || undefined }))
    },
  },
]
