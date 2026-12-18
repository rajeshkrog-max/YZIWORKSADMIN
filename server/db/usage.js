// Usage numbers from our own database, per India day (spec 0012 call 19, scope 38). Counts only: no names,
// no tracking script. Visits and page views stay in Cloudflare's analytics.
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { forbidden, invalid } from './errors.js'

export const USAGE_SERIES = [
  ['signUps', 'New accounts'],
  ['profiles', 'Profiles made'],
  ['applications', 'Applications'],
  ['businesses', 'Businesses signed up'],
  ['requirements', 'Requirements from businesses'],
  ['assessments', 'Quick checks scored'],
  ['placements', 'Placements started'],
]


export async function usageCounts(prisma, viewer, { days = 30 } = {}) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const n = Number(days)
  if (!Number.isInteger(n) || n < 1 || n > 180) throw invalid('days')
  const since = new Date(Date.now() - n * 86400000)
  const rows = {
    signUps: await prisma.$queryRaw`SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM users WHERE created_at >= ${since} AND erased_at IS NULL GROUP BY 1`,
    profiles: await prisma.$queryRaw`SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM candidate_profiles WHERE created_at >= ${since} GROUP BY 1`,
    applications: await prisma.$queryRaw`SELECT (candidate_applied_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM applications WHERE candidate_applied_at >= ${since} GROUP BY 1`,
    businesses: await prisma.$queryRaw`SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM employers WHERE created_at >= ${since} GROUP BY 1`,
    requirements: await prisma.$queryRaw`SELECT (o.created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM opportunities o WHERE o.created_at >= ${since} AND EXISTS (SELECT 1 FROM employer_members m WHERE m.user_id = o.created_by_id AND m.employer_id = o.employer_id) GROUP BY 1`,
    assessments: await prisma.$queryRaw`SELECT (scored_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM assessment_attempts WHERE status = 'scored' AND scored_at >= ${since} GROUP BY 1`,
    placements: await prisma.$queryRaw`SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*)::int AS c FROM engagements WHERE created_at >= ${since} GROUP BY 1`,
  }
  const out = {}
  for (const [key] of USAGE_SERIES) {
    const perDay = {}
    for (const r of rows[key]) perDay[new Date(r.d).toISOString().slice(0, 10)] = Number(r.c)
    out[key] = perDay
  }
  // Every day in the window, oldest first, so the page can draw it without gaps.
  const list = []
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10)
    list.push(d)
  }
  return {
    days: list,
    series: USAGE_SERIES.map(([key, label]) => {
      const values = list.map((d) => out[key][d] ?? 0)
      return { key, label, values, total: values.reduce((a, b) => a + b, 0) }
    }),
  }
}
