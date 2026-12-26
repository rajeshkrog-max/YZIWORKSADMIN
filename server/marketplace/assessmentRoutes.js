// The quick assessment (scope 28, 29, 32). Signed in only: it calls the AI, once per attempt.
import { generateDraftFromInput } from '../../netlify/lib/openai.js'
import { getAttemptsForAdmin, getOwnAssessments, takeAssessment } from '../db/assessments.js'
import { HOUR, MINUTE, UUID, adminOnly, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'

const reads = limiter(120, MINUTE)
const attempts = limiter(10, HOUR)

export const ASSESSMENT_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/me/assessment',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await getOwnAssessments(ctx.prisma, ctx.viewer, ctx.url.searchParams.get('kind') ?? 'candidate'))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/me/assessment',
    async handler(ctx) {
      signedIn(ctx)
      attempts(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      const llmCall = ctx.llmCall ?? ((args) => generateDraftFromInput({ ...args, timeoutMs: 60000 }))
      ctx.send(200, await takeAssessment(ctx.prisma, ctx.viewer, { kind: body.kind ?? 'candidate', answers: body.answers }, { llmCall }))
    },
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/marketplace/hr/people/${UUID}/assessments$`),
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, { items: await getAttemptsForAdmin(ctx.prisma, ctx.viewer, ctx.params[0]) })
    },
  },
]
