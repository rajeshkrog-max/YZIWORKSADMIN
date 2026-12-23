// Placements, payment status and internal notes (scope 36, 37, spec 0012 calls 15 to 17).
import { createEngagement, listEngagements, listOwnEngagements, setPaymentStatus, updateEngagement } from '../db/engagements.js'
import { addNote, listNotes } from '../db/notes.js'
import { changeStatus } from '../db/status.js'
import { ENGAGEMENT_INCLUDE, adminView } from '../db/engagements.js'
import { HOUR, MINUTE, UUID, adminOnly, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'
import { applicationMoveForm, noteForm, reasonForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const reads = limiter(120, MINUTE)
const writes = limiter(120, HOUR)

export const FULFILMENT_ROUTES = [
  {
    // Admins and owners make every move an application's map allows, including sending it to the business
    // and Selected (HR's own menu stops short of both). An override needs a reason.
    method: 'POST',
    pattern: new RegExp(`^/api/marketplace/hr/applications/${UUID}/status$`),
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      marketplaceFields(applicationMoveForm, body) // spec 0020 (AC-9, AC-11)
      const row = await changeStatus(ctx.prisma, ctx.viewer, {
        entity: 'application',
        id: ctx.params[0],
        version: body.version,
        to: body.to,
        reason: body.reason,
        override: body.override === true,
        input: { interviewAt: body.interviewAt },
      })
      ctx.send(200, { application: { id: row.id, status: row.status, version: row.version, statusReason: row.statusReason, interviewAt: row.interviewAt } })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me/engagements',
    async handler(ctx) {
      signedIn(ctx)
      reads(ctx.viewer.userId)
      ctx.send(200, await listOwnEngagements(ctx.prisma, ctx.viewer))
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/engagements',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      const p = ctx.url.searchParams
      ctx.send(200, await listEngagements(ctx.prisma, ctx.viewer, { status: p.get('status') || undefined, paymentStatus: p.get('payment') || undefined, cursor: p.get('cursor') || undefined }))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/engagements',
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      ctx.send(201, { engagement: await createEngagement(ctx.prisma, ctx.viewer, { applicationId: body.applicationId }) })
    },
  },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/api/marketplace/hr/engagements/${UUID}$`),
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      ctx.send(200, { engagement: await updateEngagement(ctx.prisma, ctx.viewer, { id: ctx.params[0], version: body.version, data: body.data ?? {} }) })
    },
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/marketplace/hr/engagements/${UUID}/status$`),
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      marketplaceFields(reasonForm(2000), body) // spec 0020 (AC-9)
      await changeStatus(ctx.prisma, ctx.viewer, { entity: 'engagement', id: ctx.params[0], version: body.version, to: body.to, reason: body.reason, override: body.override === true })
      const row = await ctx.prisma.engagement.findUnique({ where: { id: ctx.params[0] }, include: ENGAGEMENT_INCLUDE })
      ctx.send(200, { engagement: adminView(row) })
    },
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/marketplace/hr/engagements/${UUID}/payment$`),
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      marketplaceFields(reasonForm(2000), body) // spec 0020 (AC-9)
      ctx.send(200, { engagement: await setPaymentStatus(ctx.prisma, ctx.viewer, { id: ctx.params[0], version: body.version, to: body.to, reason: body.reason, override: body.override === true }) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/notes',
    async handler(ctx) {
      adminOnly(ctx)
      reads(ctx.viewer.userId)
      const p = ctx.url.searchParams
      ctx.send(200, await listNotes(ctx.prisma, ctx.viewer, { entityType: p.get('entityType'), entityId: p.get('entityId'), cursor: p.get('cursor') || undefined }))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/notes',
    async handler(ctx) {
      adminOnly(ctx)
      writes(ctx.viewer.userId)
      const body = await readJson(ctx.req)
      marketplaceFields(noteForm, body) // spec 0020 (AC-9)
      ctx.send(201, { note: await addNote(ctx.prisma, ctx.viewer, { entityType: body.entityType, entityId: body.entityId, body: body.body }) })
    },
  },
]
