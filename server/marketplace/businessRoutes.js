// A business signs up, keeps its details, and an admin approves it (scope 30, spec 0012 calls 6 to 8).
import { getOwnBusiness, listEmployerRequests, signUpBusiness } from '../db/businesses.js'
import { updateEmployer } from '../db/employers.js'
import { changeStatus } from '../db/status.js'
import { sendPush } from '../push.js'
import { HOUR, MINUTE, UUID, adminOnly, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'

const reads = limiter(120, MINUTE)
const signups = limiter(5, HOUR)

export const BUSINESS_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/me/business',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, { business: await getOwnBusiness(ctx.prisma, ctx.viewer) })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/me/business',
    async handler(ctx) {
      signedIn(ctx)
      signups(ctx.viewer.userId)
      const business = await signUpBusiness(ctx.prisma, ctx.viewer, await readJson(ctx.req))
      void sendPush({ title: 'New business to approve', body: String(business?.name ?? '').slice(0, 80), url: '/hr/employers', tag: 'business' })
      ctx.send(201, { business })
    },
  },
  {
    method: 'PUT',
    path: '/api/marketplace/me/business',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      const id = ctx.viewer.employerIds?.[0]
      if (!id) return ctx.send(404, { error: 'not_found' })
      await updateEmployer(ctx.prisma, ctx.viewer, { id, version: body.version, data: body.data ?? {} })
      ctx.send(200, { business: await getOwnBusiness(ctx.prisma, ctx.viewer) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/employer-requests',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      const p = ctx.url.searchParams
      ctx.send(200, await listEmployerRequests(ctx.prisma, ctx.viewer, { status: p.get('status') || undefined, cursor: p.get('cursor') || undefined }))
    },
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/marketplace/hr/employer-requests/${UUID}/status$`),
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      ctx.send(200, { employer: await changeStatus(ctx.prisma, ctx.viewer, { entity: 'employer', id: ctx.params[0], version: body.version, to: body.to, reason: body.reason }) })
    },
  },
]
