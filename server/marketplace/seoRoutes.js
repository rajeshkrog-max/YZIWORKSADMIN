// The sitemap (scope 20, spec 0012 call 18): the site's own pages and every live job on the board, read
// from the public_jobs view, so a hidden, masked-away or expired job never appears.
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { sitemapXml } from '../../netlify/lib/marketplace/jobSeo.js'
import { opportunitySlug } from '../../netlify/lib/marketplace/slug.js'
import { limiter, MINUTE } from './guards.js'

const reads = limiter(30, MINUTE)
// The first SITE_ORIGINS entry, like marketplace.js (not imported from there: that file imports this one).
const originOf = (env) => String(env.SITE_ORIGINS || 'https://yziworks.com').split(',')[0].trim().replace(/\/+$/, '')
const STATIC = ['/', '/work', '/about', '/application-process', '/meet-sera', '/business', '/terms', '/refund-policy']

async function serveSitemap(ctx) {
  reads(ctx.ip)
  const origin = originOf(ctx.env)
  const today = indiaToday()
  const rows = await ctx.prisma.$queryRaw`
    SELECT pj."ref", pj."title", pj."city_label", pj."published_at"
    FROM "public_jobs" pj
    WHERE NOT pj."inactive" AND (pj."apply_by" IS NULL OR pj."apply_by" >= ${today}::date)
    ORDER BY pj."published_at" DESC NULLS LAST LIMIT 5000`
  const pages = [
    ...STATIC.map((path) => ({ path })),
    ...rows.map((r) => ({ path: `/work/${Number(r.ref)}-${opportunitySlug(r.title, r.city_label)}`, lastmod: r.published_at ? new Date(r.published_at).toISOString().slice(0, 10) : undefined })),
  ]
  const xml = sitemapXml(origin, pages)
  ctx.res.writeHead(200, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Content-Length': Buffer.byteLength(xml, 'utf8'),
    'Cache-Control': 'public, max-age=900',
    'X-Content-Type-Options': 'nosniff',
  })
  ctx.res.end(ctx.req.method === 'HEAD' ? undefined : xml)
}

export const SEO_ROUTES = [
  { method: 'GET', path: '/api/marketplace/sitemap.xml', handler: serveSitemap },
  { method: 'HEAD', path: '/api/marketplace/sitemap.xml', handler: serveSitemap },
]
