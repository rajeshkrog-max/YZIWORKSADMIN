// The public tag lists for filters and the profile form (spec 0008, GET tags).
// Engagement types and cities: every active tag. Skills: those on at least one public job (read through
// the public_jobs view, so a hidden job's skills stay private) plus the signed in person's own.
// Spec 0010 AC-4: scope `jobs` (Find Work's filters) lists only the cities and skills on public jobs.

const KINDS = ['engagement_type', 'city', 'skill']
const out = (t) => ({ id: t.id, slug: t.slug, label: t.label, ...(t.kind === 'city' ? { state: t.state ?? null } : {}) })

export async function listPublicTags(prisma, viewer, { kind, q, limit, scope } = {}) {
  if (!KINDS.includes(kind)) return null
  const onlyJobs = scope === 'jobs'
  const take = Math.min(Math.max(Number(limit) || 50, 1), kind === 'engagement_type' ? 100 : 500) // the seeded city list is about 220; the starter skill list about 125
  const prefix = String(q ?? '').trim().toLowerCase().slice(0, 40)
  const where = { kind, active: true, ...(prefix ? { label: { startsWith: prefix, mode: 'insensitive' } } : {}) }
  if (kind === 'city' && onlyJobs) {
    const slugs = (await prisma.$queryRaw`SELECT DISTINCT "city_slug" AS "slug" FROM "public_jobs" WHERE "city_slug" IS NOT NULL`).map((r) => String(r.slug))
    if (!slugs.length) return []
    const rows = await prisma.tag.findMany({ where: { ...where, slug: { in: slugs } }, orderBy: { label: 'asc' }, take })
    return rows.map(out)
  }
  if (kind !== 'skill') {
    const rows = await prisma.tag.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }], take })
    return rows.map(out)
  }
  const onJobs = await prisma.$queryRaw`SELECT DISTINCT unnest("skill_tag_ids") AS "id" FROM "public_jobs"`
  const ids = new Set(onJobs.map((r) => String(r.id)))
  if (viewer?.userId && !onlyJobs) {
    const own = await prisma.profileTag.findMany({ where: { profile: { userId: viewer.userId } }, select: { tagId: true } })
    for (const t of own) ids.add(t.tagId)
  }
  // Spec 0013 AC-7: approved skills (the starter list and anything an admin or HR added) are offered to
  // everyone, except in Find Work's filters (AC-9), which stay on skills that are on public jobs.
  const offered = [...(ids.size ? [{ id: { in: [...ids] } }] : []), ...(onlyJobs ? [] : [{ approvedAt: { not: null } }])]
  if (!offered.length) return []
  const rows = await prisma.tag.findMany({ where: { ...where, OR: offered }, orderBy: { label: 'asc' }, take })
  return rows.map(out)
}
