// Marketplace routes for spec 0007 (Jira YW-4). Each route: { method, path | pattern, handler(ctx) }.
// ctx: { req, res, prisma, url, params, viewer, env, ip, send, startSession, endSession }.
// The router (server/marketplace.js) has already run the Origin check (AC-23), resolved the viewer from
// the cookie, and answered 401/403 for /hr/ paths without HR rights (AC-12).
import { createRateLimiter } from './deps.js'
import { otpVerified, unavailable } from './otp.js'
import { checkEmailDomainCached, marketplaceEmailDomain, marketplaceFields } from '../fieldRules.js'
import { applyForm, signInForm } from '../../netlify/lib/fields/forms.js'
import { EMAIL_DOMAIN_MESSAGE } from '../../netlify/lib/marketplace/emailDomain.js'
import { readJson, readRaw, refOf, sendDownload } from './http.js'
import { verifyGoogleAccount } from '../../netlify/lib/marketplace/googleAccount.js'
import { jobFromProjection } from '../../netlify/lib/marketplace/jobShape.js'
import { IMPORT_LIMITS, importErrorMessage } from '../../netlify/lib/marketplace/jobImportRules.js'
import { UNDER_18_MESSAGE } from '../../netlify/lib/marketplace/consentText.js'
import { MarketplaceError, forbidden } from '../db/errors.js'
import { linkGoogleAccount, normaliseEmail, signInWithGoogle, signInWithPhone, signInWithTypedEmail } from '../db/users.js'
import { latestGoogleSeraSession } from '../db/seraLink.js'
import { signInDemo } from '../db/demo.js'
import { demoAccountFor } from '../../netlify/lib/marketplace/demoAccounts.js'
import { resolveViewer } from '../db/viewer.js'
import { getPublicJob, listPublicJobs } from '../db/publicJobs.js'
import { assertFilterSlugs, listForSignedIn, matchContextFor } from '../db/signedInJobs.js'
import { parseJobFilters } from '../../netlify/lib/marketplace/jobFilters.js'
import { getByRef } from '../db/opportunities.js'
import { apply, hasApplied } from '../db/applications.js'
import { createJob, getJobForHr, listApplicantsForHr, listJobsForHr, updateJob } from '../db/jobs.js'
import { getImport, importErrorsCsv, importJobs, listImports } from '../db/jobImports.js'
import { listTags } from '../db/tags.js'
import { listCitiesByState } from '../db/locations.js'
import {
  approveSkill,
  createCityEntry,
  listCityEntries,
  listSkillEntries,
  mergeCities,
  mergeSkills,
  renameCity,
  renameSkill,
  setCityActive,
  setCityState,
  setSkillActive,
} from '../db/tagLists.js'
import { grantRole, listAdmins, revokeAdmin } from '../db/admins.js'
import { OWN_USER_INCLUDE, readinessOf } from '../db/candidateProfile.js'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { isExpired, PUBLIC_STATUSES } from '../../netlify/lib/marketplace/jobVisibility.js'

// Rate limits (AC-22), per process, in memory (one backend process).
const limits = {
  reads: createRateLimiter({ windowMs: 60 * 1000, max: 120 }),
  signIn: createRateLimiter({ windowMs: 10 * 60 * 1000, max: 15 }),
  applyIp: createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 }),
  applyUser: createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 }),
  importIp: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 20 }),
  importUser: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 5 }),
  // Spec 0009: job creates (Add a job and intake drafts) per HR person.
  createJob: createRateLimiter({ windowMs: 60 * 60 * 1000, max: 60 }),
}
const tooMany = () => new MarketplaceError(429, { error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes and try again.' })
function hit(limiter, key) {
  if (!limiter.hit(key).allowed) throw tooMany()
}


async function employerOf(prisma, id) {
  const e = await prisma.employer.findUnique({ where: { id }, select: { id: true, name: true, approvalStatus: true } })
  return e ? { id: e.id, name: e.name, status: e.approvalStatus } : null
}

/** The signed in person as the browser needs them (spec 0007 AC-2; spec 0008 AC-13 replaced `needs`). */
async function meOf(prisma, viewer) {
  if (!viewer?.userId) return null
  const user = await prisma.user.findUnique({ where: { id: viewer.userId }, include: OWN_USER_INCLUDE })
  if (!user) return null
  const { ready, missing } = await readinessOf(user)
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    // Their own confirmed WhatsApp number (null if none): the Add Google step sends a code to it (spec 0013).
    phone: user.phone ?? null,
    // Only Google proves an email; adding a business needs it (spec 0012).
    emailVerified: Boolean(viewer.emailVerified),
    roles: { hr: Boolean(viewer.canManageJobs), admin: Boolean(viewer.isAdmin), owner: Boolean(viewer.isOwner) },
    profileReady: ready,
    missing,
    // True once a job seeker profile row exists (made by saving the profile or applying); the menus use it
    // to hide Find Work and My Work from a business only account (spec 0013 AC-6).
    hasProfile: Boolean(viewer.candidateProfileId),
    // A signed up business and where its approval stands (spec 0012), for the menu and the business page.
    employer: viewer.employerIds?.length ? await employerOf(prisma, viewer.employerIds[0]) : null,
  }
}

/** Finish a sign in: stamp the cookie no earlier than a revocation the sign in itself made. */
async function finishSignIn(ctx, result, method) {
  const iat = Math.max(Date.now(), result.revokedAt ?? 0)
  ctx.startSession({ userId: result.user.id, method, iat })
  const viewer = await resolveViewer(ctx.prisma, { userId: result.user.id, issuedAt: iat, method })
  ctx.send(200, { user: await meOf(ctx.prisma, viewer) })
}

// ---------------------------------------------------------------------------------------------
// Sign in (AC-2)
// ---------------------------------------------------------------------------------------------

const authRoutes = [
  {
    method: 'POST',
    path: '/api/marketplace/auth/google',
    async handler(ctx) {
      hit(limits.signIn, ctx.ip)
      const body = await readJson(ctx.req)
      const clientId = ctx.env.GOOGLE_CLIENT_ID || ctx.env.VITE_GOOGLE_CLIENT_ID || ''
      const allowMock = ctx.env.SERA_ALLOW_MOCK_LOGIN === '1'
      if (!clientId && !allowMock) throw unavailable('Sign in with Google')
      const google = await verifyGoogleAccount(body.accessToken, { clientId, allowMock, mockEmail: body.mockEmail, mockName: body.mockName })
      if (!google.ok) throw new MarketplaceError(401, { error: 'google_failed', message: google.error })
      let phoneOnFile = null
      if (body.phoneAction === 'confirm') {
        phoneOnFile = { confirm: true, phone: body.phone, msg91Verified: await otpVerified(ctx.env, body) }
      } else if (body.phoneAction === 'remove') {
        phoneOnFile = { remove: true }
      }
      const result = await signInWithGoogle(ctx.prisma, {
        email: google.account.email,
        emailVerified: google.account.emailVerified,
        googleSub: google.account.sub,
        name: google.account.name,
        phoneOnFile,
      })
      await finishSignIn(ctx, result, 'google')
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/auth/phone',
    async handler(ctx) {
      hit(limits.signIn, ctx.ip)
      const body = await readJson(ctx.req)
      const result = await signInWithPhone(ctx.prisma, { phone: body.phone, msg91Verified: await otpVerified(ctx.env, body) })
      await finishSignIn(ctx, result, 'phone')
    },
  },
  {
    // Demo sign in: type a demo email and you are in. Off unless MARKETPLACE_DEMO_LOGIN=1. Only the
    // accounts in demoAccounts.js work, and none of them can ever hold admin, HR or owner rights.
    method: 'GET',
    path: '/api/marketplace/auth/demo',
    async handler(ctx) {
      ctx.send(200, { enabled: ctx.env.MARKETPLACE_DEMO_LOGIN === '1' })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/auth/demo',
    async handler(ctx) {
      hit(limits.signIn, ctx.ip)
      if (ctx.env.MARKETPLACE_DEMO_LOGIN !== '1') throw new MarketplaceError(404, { error: 'not_found' })
      const body = await readJson(ctx.req)
      const account = demoAccountFor(body.email)
      if (!account) throw new MarketplaceError(401, { error: 'not_a_demo_email', message: 'That is not a demo email. Use Google or WhatsApp to sign in.' })
      await finishSignIn(ctx, await signInDemo(ctx.prisma, account), 'phone')
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/auth/email',
    async handler(ctx) {
      hit(limits.signIn, ctx.ip)
      const body = await readJson(ctx.req)
      // Spec 0013 AC-1 to AC-3: a new account needs an email whose domain can receive mail. An existing
      // account is never refused here, and a lookup fault lets the email through.
      const email = normaliseEmail(body.email)
      const known = await ctx.prisma.user.findUnique({ where: { email }, select: { id: true, name: true } })
      // Spec 0020 (AC-1, AC-4, AC-12): the shared rules; a stored name typed again unchanged still passes.
      marketplaceFields(signInForm, body, { before: known ? { email, name: known.name } : null })
      if (!known) {
        const check = await checkEmailDomainCached(ctx.env, email)
        if (!check.ok) throw new MarketplaceError(422, { error: 'email_domain', reason: check.reason, message: EMAIL_DOMAIN_MESSAGE[check.reason] })
      }
      const result = await signInWithTypedEmail(ctx.prisma, {
        email: body.email,
        name: body.name,
        phone: body.phone,
        msg91Verified: await otpVerified(ctx.env, body),
      })
      await finishSignIn(ctx, result, 'phone')
    },
  },
  {
    // Spec 0013 AC-10, AC-11: link a Google account to the account the person is signed in to. Needs a fresh
    // WhatsApp code for the account's own number, so a borrowed phone or cookie cannot attach a new sign in.
    method: 'POST',
    path: '/api/marketplace/me/google',
    async handler(ctx) {
      if (!ctx.viewer.userId) throw new MarketplaceError(401, { error: 'sign_in_required' })
      hit(limits.signIn, ctx.ip)
      const body = await readJson(ctx.req)
      const clientId = ctx.env.GOOGLE_CLIENT_ID || ctx.env.VITE_GOOGLE_CLIENT_ID || ''
      const allowMock = ctx.env.SERA_ALLOW_MOCK_LOGIN === '1'
      if (!clientId && !allowMock) throw unavailable('Sign in with Google')
      const google = await verifyGoogleAccount(body.accessToken, { clientId, allowMock, mockEmail: body.mockEmail, mockName: body.mockName })
      if (!google.ok) throw new MarketplaceError(401, { error: 'google_failed', message: google.error })
      const own = await ctx.prisma.user.findUnique({ where: { id: ctx.viewer.userId }, select: { email: true, phone: true, googleSub: true } })
      if (!own) throw new MarketplaceError(401, { error: 'sign_in_required' })
      if (own.googleSub) throw new MarketplaceError(409, { error: 'already_linked' })
      if (!own.phone) throw new MarketplaceError(422, { error: 'phone_missing' })
      const msg91Verified = await otpVerified(ctx.env, { phone: own.phone, msg91Token: body.msg91Token })
      const different = own.email.toLowerCase() !== google.account.email
      const oldEmailHasGoogleReport = different && Boolean(await latestGoogleSeraSession(own.email))
      const result = await linkGoogleAccount(ctx.prisma, ctx.viewer, {
        email: google.account.email,
        emailVerified: google.account.emailVerified,
        googleSub: google.account.sub,
        name: google.account.name,
        msg91Verified,
        oldEmailHasGoogleReport,
      })
      await finishSignIn(ctx, result, 'google')
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/auth/signout',
    async handler(ctx) {
      ctx.endSession()
      ctx.send(200, { ok: true })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/me',
    async handler(ctx) {
      ctx.send(200, { user: await meOf(ctx.prisma, ctx.viewer) })
    },
  },
]

// ---------------------------------------------------------------------------------------------
// Public job board (AC-14 to AC-20)
// ---------------------------------------------------------------------------------------------

const jobRoutes = [
  {
    method: 'GET',
    path: '/api/marketplace/jobs',
    async handler(ctx) {
      hit(limits.reads, ctx.ip)
      // Spec 0008 AC-3 to AC-6, AC-16: filters from the address, checked; `for=me` needs a ready profile.
      const parsed = parseJobFilters(ctx.url.searchParams)
      if (!parsed.ok) throw new MarketplaceError(400, { error: 'invalid', field: parsed.field })
      const filters = parsed.filters
      await assertFilterSlugs(ctx.prisma, filters)
      const q = { cursor: ctx.url.searchParams.get('cursor') ?? undefined, limit: ctx.url.searchParams.get('limit') ?? undefined, today: indiaToday(), filters }
      if (filters.forMe) {
        if (!ctx.viewer.userId) throw new MarketplaceError(401, { error: 'sign_in_required' })
        const m = await matchContextFor(ctx.prisma, ctx.viewer)
        if (m.state !== 'ok') throw new MarketplaceError(422, { error: 'profile_required', missing: m.missing })
        return ctx.send(200, await listForSignedIn(ctx.prisma, ctx.viewer, { ...q, match: m.match }))
      }
      ctx.send(200, ctx.viewer.userId ? await listForSignedIn(ctx.prisma, ctx.viewer, q) : await listPublicJobs(ctx.prisma, q))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/jobs\/([^/]+)$/,
    async handler(ctx) {
      hit(limits.reads, ctx.ip)
      const ref = refOf(ctx.params[0])
      const today = indiaToday()
      if (!ctx.viewer.userId) return ctx.send(200, { job: await getPublicJob(ctx.prisma, ref, { today }) })
      const view = await getByRef(ctx.prisma, ctx.viewer, ref, { today })
      // HR and admins get the HR view from getByRef; the board shows them the public face.
      const visible = view.visible ?? true
      if (!visible || (view.status && !PUBLIC_STATUSES.includes(view.status))) throw new MarketplaceError(404, { error: 'not_found' })
      const applied = await hasApplied(ctx.prisma, ctx.viewer, view.id)
      const face = view.company !== undefined ? view : { ...view, company: view.companyName, expired: isExpired(view, today), canApply: !isExpired(view, today) }
      ctx.send(200, { job: jobFromProjection(face, { detail: true, applied }) })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/marketplace\/jobs\/([^/]+)\/apply$/,
    async handler(ctx) {
      if (!ctx.viewer.userId) throw new MarketplaceError(401, { error: 'sign_in_required' })
      hit(limits.applyIp, ctx.ip)
      hit(limits.applyUser, ctx.viewer.userId)
      const body = await readJson(ctx.req)
      try {
        marketplaceFields(applyForm, body) // spec 0020 (AC-9)
        const app = await apply(ctx.prisma, ctx.viewer, { ref: refOf(ctx.params[0]), note: body.note })
        ctx.send(201, { applicationId: app.id })
      } catch (err) {
        if (err instanceof MarketplaceError && err.body?.error === 'age_rule') {
          throw new MarketplaceError(422, { error: 'age_rule', message: UNDER_18_MESSAGE })
        }
        throw err
      }
    },
  },
]

// ---------------------------------------------------------------------------------------------
// HR (AC-1, AC-4 to AC-11, AC-21). The router already refused anyone without HR rights.
// ---------------------------------------------------------------------------------------------

const boolParam = (v) => (v === 'true' ? true : v === 'false' ? false : undefined)

const hrRoutes = [
  {
    method: 'GET',
    path: '/api/marketplace/hr/jobs',
    async handler(ctx) {
      const p = ctx.url.searchParams
      ctx.send(
        200,
        await listJobsForHr(ctx.prisma, ctx.viewer, {
          cursor: p.get('cursor') ?? undefined,
          limit: p.get('limit') ?? undefined,
          q: p.get('q') ?? '',
          visible: boolParam(p.get('visible')),
          active: boolParam(p.get('active')),
          masked: boolParam(p.get('masked')),
          status: p.get('status') ?? undefined,
          staleDrafts: p.get('staleDrafts') ?? undefined,
          pastApplyBy: p.get('pastApplyBy') ?? undefined,
        }),
      )
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/jobs',
    async handler(ctx) {
      hit(limits.createJob, ctx.viewer.userId)
      ctx.send(201, { job: await createJob(ctx.prisma, ctx.viewer, await readJson(ctx.req)) })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)$/,
    async handler(ctx) {
      ctx.send(200, { job: await getJobForHr(ctx.prisma, ctx.viewer, Number(ctx.params[0])) })
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)$/,
    async handler(ctx) {
      const body = await readJson(ctx.req)
      ctx.send(200, { job: await updateJob(ctx.prisma, ctx.viewer, { ref: Number(ctx.params[0]), version: body.version, data: body }) })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/jobs\/(\d+)\/applications$/,
    async handler(ctx) {
      ctx.send(200, await listApplicantsForHr(ctx.prisma, ctx.viewer, { ref: Number(ctx.params[0]), cursor: ctx.url.searchParams.get('cursor') ?? undefined }))
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/jobs/import',
    async handler(ctx) {
      hit(limits.importIp, ctx.ip)
      hit(limits.importUser, ctx.viewer.userId)
      const buffer = await readRaw(ctx.req, IMPORT_LIMITS.maxBytes, 'file_too_large').catch((err) => {
        if (err instanceof MarketplaceError && err.status === 413) {
          throw new MarketplaceError(413, { error: 'file_too_large', message: importErrorMessage('file_too_large') })
        }
        throw err
      })
      const result = await importJobs(ctx.prisma, ctx.viewer, { buffer, fileName: ctx.url.searchParams.get('name') ?? '' })
      ctx.send(200, result)
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/imports',
    async handler(ctx) {
      ctx.send(200, await listImports(ctx.prisma, ctx.viewer, { cursor: ctx.url.searchParams.get('cursor') ?? undefined }))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/imports\/([0-9a-fA-F-]{36})$/,
    async handler(ctx) {
      ctx.send(200, { run: await getImport(ctx.prisma, ctx.viewer, ctx.params[0]) })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/marketplace\/hr\/imports\/([0-9a-fA-F-]{36})\/errors\.csv$/,
    async handler(ctx) {
      const file = await importErrorsCsv(ctx.prisma, ctx.viewer, ctx.params[0])
      sendDownload(ctx.res, { body: file.body, fileName: file.fileName, contentType: 'text/csv; charset=utf-8' })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/tags',
    async handler(ctx) {
      const kind = ctx.url.searchParams.get('kind')
      if (!['engagement_type', 'city', 'skill'].includes(kind)) throw new MarketplaceError(422, { error: 'invalid', field: 'kind' })
      const state = ctx.url.searchParams.get('state')
      if (kind === 'city' && state) {
        return ctx.send(200, { items: await listCitiesByState(ctx.prisma, state, { q: ctx.url.searchParams.get('q') ?? '' }) })
      }
      const q = String(ctx.url.searchParams.get('q') ?? '').trim().toLowerCase()
      const tags = await listTags(ctx.prisma, { kind })
      ctx.send(200, { items: q ? tags.filter((t) => t.label.toLowerCase().includes(q)) : tags })
    },
  },
  // The HR Lists screen (spec 0011: skills and cities).
  {
    method: 'GET',
    path: '/api/marketplace/hr/lists',
    async handler(ctx) {
      const p = ctx.url.searchParams
      const kind = p.get('kind')
      if (kind === 'skill') {
        return ctx.send(200, await listSkillEntries(ctx.prisma, ctx.viewer, { q: p.get('q') ?? '', view: p.get('view') ?? 'all', cursor: p.get('cursor') ?? undefined }))
      }
      if (kind === 'city') {
        return ctx.send(200, await listCityEntries(ctx.prisma, ctx.viewer, { q: p.get('q') ?? '', state: p.get('state') ?? undefined, view: p.get('view') ?? 'all', cursor: p.get('cursor') ?? undefined }))
      }
      throw new MarketplaceError(422, { error: 'invalid', field: 'kind' })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/lists/cities',
    async handler(ctx) {
      const body = await readJson(ctx.req)
      ctx.send(201, { entry: await createCityEntry(ctx.prisma, ctx.viewer, { label: body.label, state: body.state }) })
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/marketplace\/hr\/lists\/([0-9a-fA-F-]{36})$/,
    async handler(ctx) {
      const body = await readJson(ctx.req)
      const id = ctx.params[0]
      const changes = ['label', 'active', 'approved', 'state'].filter((k) => body[k] !== undefined)
      if (changes.length !== 1) throw new MarketplaceError(422, { error: 'invalid' })
      if (body.approved !== undefined && body.approved !== true) throw new MarketplaceError(422, { error: 'invalid', field: 'approved' })
      const existing = await ctx.prisma.tag.findUnique({ where: { id }, select: { kind: true } })
      if (!existing || !['skill', 'city'].includes(existing.kind)) throw new MarketplaceError(404, { error: 'not_found' })
      let entry
      if (existing.kind === 'city') {
        entry =
          changes[0] === 'label' ? await renameCity(ctx.prisma, ctx.viewer, { id, label: body.label })
          : changes[0] === 'active' ? await setCityActive(ctx.prisma, ctx.viewer, { id, active: body.active })
          : changes[0] === 'state' ? await setCityState(ctx.prisma, ctx.viewer, { id, state: body.state })
          : (() => { throw new MarketplaceError(422, { error: 'invalid', field: 'approved' }) })()
      } else {
        entry =
          changes[0] === 'label' ? await renameSkill(ctx.prisma, ctx.viewer, { id, label: body.label })
          : changes[0] === 'active' ? await setSkillActive(ctx.prisma, ctx.viewer, { id, active: body.active })
          : changes[0] === 'approved' ? await approveSkill(ctx.prisma, ctx.viewer, { id })
          : (() => { throw new MarketplaceError(422, { error: 'invalid', field: 'state' }) })()
      }
      ctx.send(200, { entry })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/marketplace\/hr\/lists\/([0-9a-fA-F-]{36})\/merge$/,
    async handler(ctx) {
      const body = await readJson(ctx.req)
      const id = ctx.params[0]
      const existing = await ctx.prisma.tag.findUnique({ where: { id }, select: { kind: true } })
      if (!existing || !['skill', 'city'].includes(existing.kind)) throw new MarketplaceError(404, { error: 'not_found' })
      const result = existing.kind === 'city'
        ? await mergeCities(ctx.prisma, ctx.viewer, { fromId: id, intoId: body.intoId })
        : await mergeSkills(ctx.prisma, ctx.viewer, { fromId: id, intoId: body.intoId })
      ctx.send(200, result)
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/team',
    async handler(ctx) {
      if (!ctx.viewer.isOwner) throw forbidden()
      ctx.send(200, { items: await listAdmins(ctx.prisma, ctx.viewer) })
    },
  },
  {
    method: 'POST',
    path: '/api/marketplace/hr/team',
    async handler(ctx) {
      const body = await readJson(ctx.req)
      await marketplaceEmailDomain(ctx.env, typeof body.email === 'string' ? body.email.trim().toLowerCase() : '') // spec 0020 (AC-7)
      const grant = await grantRole(ctx.prisma, ctx.viewer, { email: body.email, role: body.role })
      ctx.send(201, { grantId: grant.id, role: grant.role })
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/marketplace\/hr\/team\/([0-9a-fA-F-]{36})$/,
    async handler(ctx) {
      await revokeAdmin(ctx.prisma, ctx.viewer, { userId: ctx.params[0] })
      ctx.send(200, { ok: true })
    },
  },
]

export const JOB_ROUTES = [...authRoutes, ...jobRoutes, ...hrRoutes]
