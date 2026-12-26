// Jobs from other job boards (spec 0016). Public reads for the Work page; the sync status is for admins.
// Kept out of search engine data on purpose (Remotive's terms): the answers say noindex and nothing here feeds jobSeo or the sitemap.
import { feedFacets, getFeedJob, listFeedJobs, listFeedSources, listSavedFeedJobs, saveFeedJob, unsaveFeedJob } from '../db/feedJobs.js'
import { MarketplaceError } from '../db/errors.js'
import { practiceAllowed } from '../../netlify/lib/marketplace/feedJobs/normalize.js'
import { parseFeedFilters } from '../../netlify/lib/marketplace/feedJobs/filters.js'
import { appliedFeedJobIds, applyToFeedJob, listMyFeedApplications, getFeedApplicationCv, listFeedApplicationsForHr } from '../db/feedApplications.js'
import { RESUME_MAX_BYTES } from '../db/resumes.js'
import { MINUTE, UUID, adminOnly, limiter, signedIn } from './guards.js'
import { readRaw, sendDownload } from './http.js'

const applyWrites = limiter(10, 60 * MINUTE)
const applyReads = limiter(60, MINUTE)
const hrReads = limiter(120, MINUTE)
const hrCvs = limiter(60, MINUTE)

/** A header the browser sent percent encoded (a file name may hold any letter). Bad encoding gives nothing. */
function decodedHeader(value) {
  try {
    return value ? decodeURIComponent(String(value)) : null
  } catch {
    return null
  }
}

const reads = limiter(180, MINUTE)
const statusReads = limiter(60, MINUTE)
const saveReads = limiter(60, MINUTE)
const saveWrites = limiter(60, MINUTE)

function publicAnswer(ctx, body) {
  ctx.res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  const headers = ctx.res.mpHeaders?.['Set-Cookie']
    ? { 'Cache-Control': 'no-store' }
    : { 'Cache-Control': 'public, max-age=60', Vary: 'Accept-Encoding' }
  ctx.send(200, body, headers)
}

// Keep internal board keys out of every public response (only used here to compute `practice`).
const publicFeedJob = ({ source, ...job }, env) => ({ ...job, practice: practiceAllowed(source, env) })

export const FEED_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/feed-jobs',
    public: true,
    async handler(ctx) {
      reads(ctx.ip)
      const parsed = parseFeedFilters(ctx.url.searchParams)
      if (!parsed.ok) throw new MarketplaceError(400, { error: 'invalid', field: parsed.field })
      const page = await listFeedJobs(ctx.prisma, { filters: parsed.filters, limit: parsed.limit, cursor: parsed.cursor })
      publicAnswer(ctx, { ...page, items: page.items.map((j) => publicFeedJob(j, ctx.env)) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/feed-jobs/facets',
    public: true,
    async handler(ctx) {
      reads(ctx.ip)
      publicAnswer(ctx, await feedFacets(ctx.prisma))
    },
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/marketplace/feed-jobs/${UUID}$`),
    public: true,
    async handler(ctx) {
      reads(ctx.ip)
      const job = await getFeedJob(ctx.prisma, ctx.params[0])
      publicAnswer(ctx, { job: publicFeedJob(job, ctx.env) })
    },
  },
  {
    // The signed in person's saved jobs (private to them, never cached).
    method: 'GET',
    path: '/api/marketplace/feed-saves',
    async handler(ctx) {
      signedIn(ctx)
      saveReads(ctx.viewer.userId)
      const items = await listSavedFeedJobs(ctx.prisma, ctx.viewer.userId)
      ctx.res.setHeader('Cache-Control', 'private, no-store')
      ctx.send(200, { items: items.map((j) => publicFeedJob(j, ctx.env)) })
    },
  },
  {
    method: 'PUT',
    pattern: new RegExp(`^/api/marketplace/feed-saves/${UUID}$`),
    async handler(ctx) {
      signedIn(ctx)
      saveWrites(ctx.viewer.userId)
      await saveFeedJob(ctx.prisma, ctx.viewer.userId, ctx.params[0])
      ctx.send(200, { ok: true })
    },
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/api/marketplace/feed-saves/${UUID}$`),
    async handler(ctx) {
      signedIn(ctx)
      saveWrites(ctx.viewer.userId)
      await unsaveFeedJob(ctx.prisma, ctx.viewer.userId, ctx.params[0])
      ctx.send(200, { ok: true })
    },
  },
  {
    // Apply with a CV for a job listed as YZI Works' own (spec 0019). The body is the PDF itself.
    method: 'POST',
    pattern: new RegExp(`^/api/marketplace/feed-jobs/${UUID}/apply$`),
    async handler(ctx) {
      signedIn(ctx)
      applyWrites(ctx.viewer.userId)
      const buffer = await readRaw(ctx.req, RESUME_MAX_BYTES, 'too_large')
      const fileName = decodedHeader(ctx.req.headers['x-file-name'])
      ctx.send(200, await applyToFeedJob(ctx.prisma, ctx.viewer, ctx.params[0], { buffer, fileName, storage: ctx.storage }))
    },
  },
  {
    // The jobs this person has applied for, so a card can say "Applied".
    method: 'GET',
    path: '/api/marketplace/feed-applications',
    async handler(ctx) {
      signedIn(ctx)
      applyReads(ctx.viewer.userId)
      ctx.res.setHeader('Cache-Control', 'private, no-store')
      ctx.send(200, { ids: await appliedFeedJobIds(ctx.prisma, ctx.viewer.userId) })
    },
  },
  {
    // The same applications with their titles, for the Dashboard's My applications.
    method: 'GET',
    path: '/api/marketplace/me/feed-applications',
    async handler(ctx) {
      signedIn(ctx)
      applyReads(ctx.viewer.userId)
      ctx.res.setHeader('Cache-Control', 'private, no-store')
      ctx.send(200, { items: await listMyFeedApplications(ctx.prisma, ctx.viewer.userId) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/feed-applications',
    async handler(ctx) {
      signedIn(ctx)
      hrReads(ctx.viewer.userId)
      ctx.res.setHeader('Cache-Control', 'private, no-store')
      ctx.send(200, { items: await listFeedApplicationsForHr(ctx.prisma, ctx.viewer) })
    },
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/marketplace/hr/feed-applications/${UUID}/cv$`),
    async handler(ctx) {
      signedIn(ctx)
      hrCvs(ctx.viewer.userId)
      const file = await getFeedApplicationCv(ctx.prisma, ctx.viewer, ctx.params[0], { storage: ctx.storage })
      sendDownload(ctx.res, { body: file.body, fileName: file.fileName, contentType: 'application/pdf' })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/hr/feeds',
    async handler(ctx) {
      adminOnly(ctx)
      statusReads(ctx.viewer.userId)
      ctx.send(200, { items: await listFeedSources(ctx.prisma) })
    },
  },
]
