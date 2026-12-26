// A business signs up, keeps its details, and an admin approves it (scope 30, spec 0012 calls 6 to 8).
import { getOwnBusiness, listEmployerRequests, signUpBusiness } from '../db/businesses.js'
import { updateEmployer } from '../db/employers.js'
import { changeStatus } from '../db/status.js'
import { sendPush } from '../push.js'
import { MarketplaceError } from '../db/errors.js'
import { normaliseIndianPhone } from '../db/users.js'
import { HOUR, MINUTE, UUID, adminOnly, limiter, signedIn } from './guards.js'
import { readJson } from './http.js'
import { otpVerified } from './otp.js'
import { reasonForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const reads = limiter(120, MINUTE)
const signups = limiter(5, HOUR)

const badPhone = () => new MarketplaceError(422, { error: 'invalid', field: 'contactPhone' })

/**
 * Spec 0013 AC-4 and AC-5: a business phone is an Indian mobile number proven with a WhatsApp code. The
 * account's own confirmed number needs no new code. → the number as stored, "+91" and 10 digits.
 */
async function provenBusinessPhone(ctx, { phone, msg91Token }) {
  let clean
  try {
    clean = normaliseIndianPhone(phone)
  } catch {
    throw badPhone()
  }
  const own = await ctx.prisma.user.findUnique({ where: { id: ctx.viewer.userId }, select: { phone: true } })
  if (own?.phone === clean) return clean
  if (!msg91Token || !(await otpVerified(ctx.env, { phone: clean, msg91Token }))) {
    throw new MarketplaceError(422, { error: 'phone_not_verified' })
  }
  return clean
}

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
      const { msg91Token, ...input } = await readJson(ctx.req)
      // signUpBusiness refuses first when the person already has a business, so that answer does not cost a code check.
      if (!ctx.viewer.employerIds?.length) {
        input.contactPhone = await provenBusinessPhone(ctx, { phone: input.contactPhone, msg91Token })
      }
      const business = await signUpBusiness(ctx.prisma, ctx.viewer, input)
      void sendPush({ title: 'New business to approve', body: String(business?.name ?? '').slice(0, 80), url: '/recruitment/employers', tag: 'business' })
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
      const { msg91Token, ...data } = body.data ?? {}
      // Spec 0013 AC-5: only a changed number needs a code. A blank number cannot replace one.
      if ('contactPhone' in data) {
        const current = (await getOwnBusiness(ctx.prisma, ctx.viewer))?.contactPhone ?? ''
        const sent = String(data.contactPhone ?? '').trim()
        if (sent !== String(current).trim()) {
          data.contactPhone = await provenBusinessPhone(ctx, { phone: sent, msg91Token })
        }
      }
      await updateEmployer(ctx.prisma, ctx.viewer, { id, version: body.version, data })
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
      marketplaceFields(reasonForm(500), body) // spec 0020 (AC-9)
      ctx.send(200, { employer: await changeStatus(ctx.prisma, ctx.viewer, { entity: 'employer', id: ctx.params[0], version: body.version, to: body.to, reason: body.reason }) })
    },
  },
]
