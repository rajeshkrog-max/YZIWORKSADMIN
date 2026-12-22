// Jobs from other job boards (spec 0016). Public reads for the Work page; the sync status is for admins.
// Kept out of search engine data on purpose (Remotive's terms): the answers say noindex and nothing here feeds jobSeo or the sitemap.
import { feedFacets, getFeedJob, listFeedJobs, listFeedSources, listSavedFeedJobs, saveFeedJob, unsaveFeedJob } from '../db/feedJobs.js'
import { MarketplaceError } from '../db/errors.js'
import { practiceAllowed } from '../../netlify/lib/marketplace/feedJobs/normalize.js'
import { parseFeedFilters } from '../../netlify/lib/marketplace/feedJobs/filters.js'
import { MINUTE, UUID, adminOnly, limiter, signedIn } from './guards.js'

const reads = limiter(180, MINUTE)
const statusReads = limiter(60, MINUTE)
const saveReads = limiter(60, MINUTE)
const saveWrites = limiter(60, MINUTE)

function publicAnswer(ctx, body) {
  ctx.res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  ctx.res.setHeader('Cache-Control', 'public, max-age=60')
  ctx.send(200, body)
}

export const FEED_ROUTES = [
  {
    method: 'GET',
    path: '/api/marketplace/feed-jobs',
    async handler(ctx) {
      reads(ctx.ip)
      const parsed = parseFeedFilters(ctx.url.searchParams)
      if (!parsed.ok) throw new MarketplaceError(400, { error: 'invalid', field: parsed.field })
      const page = await listFeedJobs(ctx.prisma, { filters: parsed.filters, limit: parsed.limit, cursor: parsed.cursor })
      publicAnswer(ctx, { ...page, items: page.items.map((j) => ({ ...j, practice: practiceAllowed(j.source, ctx.env) })) })
    },
  },
  {
    method: 'GET',
    path: '/api/marketplace/feed-jobs/facets',
    async handler(ctx) {
      reads(ctx.ip)
      publicAnswer(ctx, await feedFacets(ctx.prisma))
    },
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/marketplace/feed-jobs/${UUID}$`),
    async handler(ctx) {
      reads(ctx.ip)
      const job = await getFeedJob(ctx.prisma, ctx.params[0])
      publicAnswer(ctx, { job: { ...job, practice: practiceAllowed(job.source, ctx.env) } })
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
      ctx.send(200, { items: items.map((j) => ({ ...j, practice: practiceAllowed(j.source, ctx.env) })) })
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
    method: 'GET',
    path: '/api/marketplace/hr/feeds',
    async handler(ctx) {
      adminOnly(ctx)
      statusReads(ctx.viewer.userId)
      ctx.send(200, { items: await listFeedSources(ctx.prisma) })
    },
  },
]
