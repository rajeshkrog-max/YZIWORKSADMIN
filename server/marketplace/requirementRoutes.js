// A business's own requirements (spec 0012 calls 9, 10). Approved businesses only.
import { listOwnRequirements, submitRequirement } from '../db/requirements.js'
import { sendPush } from '../push.js'
import { HOUR, MINUTE, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'

const reads = limiter(120, MINUTE)
const submits = limiter(10, HOUR)

export const REQUIREMENT_ROUTES = [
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
