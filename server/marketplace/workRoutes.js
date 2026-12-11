// A signed in person's own work: availability (scope 34).
import { getAvailability, setAvailability } from '../db/availability.js'
import { HOUR, MINUTE, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'

const reads = limiter(120, MINUTE)
const writes = limiter(60, HOUR)

export const WORK_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/me/availability',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, { availability: await getAvailability(ctx.prisma, ctx.viewer) })
    },
  },
  {
    method: 'PUT',
    path: '/api/marketplace/me/availability',
    async handler(ctx) {
      signedIn(ctx)
      writes(ctx.viewer.userId)
      ctx.send(200, { availability: await setAvailability(ctx.prisma, ctx.viewer, await readJson(ctx.req)) })
    },
  },
]
