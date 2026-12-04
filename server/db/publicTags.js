// The public tag lists for filters and the profile form (spec 0008, GET tags).
// Engagement types and cities: every active tag. Skills: those on at least one public job (read through
// the public_jobs view, so a hidden job's skills stay private) plus the signed in person's own.

const KINDS = ['engagement_type', 'city', 'skill']
const out = (t) => ({ id: t.id, slug: t.slug, label: t.label })

export async function listPublicTags(prisma, viewer, { kind, q, limit } = {}) {
  if (!KINDS.includes(kind)) return null
  const take = Math.min(Math.max(Number(limit) || 50, 1), 100)
  const prefix = String(q ?? '').trim().toLowerCase().slice(0, 40)
  const where = { kind, active: true, ...(prefix ? { label: { startsWith: prefix, mode: 'insensitive' } } : {}) }
  if (kind !== 'skill') {
    const rows = await prisma.tag.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }], take })
    return rows.map(out)
  }
  const onJobs = await prisma.$queryRaw`SELECT DISTINCT unnest("skill_tag_ids") AS "id" FROM "public_jobs"`
  const ids = new Set(onJobs.map((r) => String(r.id)))
  if (viewer?.userId) {
    const own = await prisma.profileTag.findMany({ where: { profile: { userId: viewer.userId } }, select: { tagId: true } })
    for (const t of own) ids.add(t.tagId)
  }
  if (!ids.size) return []
  const rows = await prisma.tag.findMany({ where: { ...where, id: { in: [...ids] } }, orderBy: { label: 'asc' }, take })
  return rows.map(out)
}
