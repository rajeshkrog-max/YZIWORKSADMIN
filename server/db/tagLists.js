// The HR Lists screen for skills (spec 0011 AC-9, AC-10, AC-11, skills only; the city half waits for the PIN and
// State data). HR, admins and owners can look through every skill, see how many profiles and jobs use it, fix
// its name, switch it off and on, approve it, and merge a duplicate into the skill it should have been.
// It shows counts, never which candidates use a skill. Every change is logged (entity tag).
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { newTagLabel } from '../../netlify/lib/fields/forms.js'
import { nameKey, tagSlug } from '../../netlify/lib/marketplace/names.js'
import { actorOf, logChanges } from './activity.js'
import { MarketplaceError, conflictNamed, forbidden, invalid, notFound } from './errors.js'
import { inTransaction, scalarsOf } from './shared.js'

export const LIST_VIEWS = ['all', 'not_approved', 'off']
const PAGE = 50

function requireHr(viewer) {
  if (!canManageJobs(viewer)) throw forbidden()
}

const entryOut = (t, counts, target) => ({
  id: t.id,
  label: t.label,
  slug: t.slug,
  active: t.active,
  approved: t.approvedAt != null,
  createdAt: t.createdAt.toISOString(),
  aliases: t.searchAliases ?? [],
  mergedInto: t.mergedIntoId ? { id: t.mergedIntoId, label: target?.get(t.mergedIntoId) ?? null } : null,
  profiles: counts?.profiles ?? 0,
  jobs: counts?.jobs ?? 0,
})

async function countsFor(db, ids) {
  const counts = new Map(ids.map((id) => [id, { profiles: 0, jobs: 0 }]))
  if (!ids.length) return counts
  const profiles = await db.profileTag.groupBy({ by: ['tagId'], where: { tagId: { in: ids } }, _count: { _all: true } })
  const jobs = await db.opportunityTag.groupBy({ by: ['tagId'], where: { tagId: { in: ids } }, _count: { _all: true } })
  for (const r of profiles) counts.get(r.tagId).profiles = r._count._all
  for (const r of jobs) counts.get(r.tagId).jobs = r._count._all
  return counts
}

async function oneEntry(db, id) {
  const t = await db.tag.findUnique({ where: { id } })
  if (!t || t.kind !== 'skill') throw notFound()
  const counts = await countsFor(db, [t.id])
  const target = t.mergedIntoId ? new Map([[t.mergedIntoId, (await db.tag.findUnique({ where: { id: t.mergedIntoId } }))?.label]]) : null
  return entryOut(t, counts.get(t.id), target)
}

/** Skills for the Lists screen. views: all, not_approved (waiting for approval, newest first), off (switched off or merged). */
export async function listSkillEntries(prisma, viewer, { q, view = 'all', cursor } = {}) {
  requireHr(viewer)
  if (!LIST_VIEWS.includes(view)) throw invalid('view')
  const text = String(q ?? '').trim().slice(0, 40)
  const skip = Math.max(Number.parseInt(cursor, 10) || 0, 0)
  const where = {
    kind: 'skill',
    ...(view === 'not_approved' ? { approvedAt: null, mergedIntoId: null } : {}),
    ...(view === 'off' ? { active: false } : {}),
    ...(text ? { OR: [{ label: { contains: text, mode: 'insensitive' } }, { searchAliases: { has: nameKey(text) } }] } : {}),
  }
  const rows = await prisma.tag.findMany({
    where,
    orderBy: view === 'not_approved' ? [{ createdAt: 'desc' }, { id: 'desc' }] : [{ label: 'asc' }, { id: 'asc' }],
    take: PAGE + 1,
    skip,
  })
  const page = rows.slice(0, PAGE)
  const counts = await countsFor(prisma, page.map((t) => t.id))
  const targetIds = [...new Set(page.map((t) => t.mergedIntoId).filter(Boolean))]
  const targets = new Map((targetIds.length ? await prisma.tag.findMany({ where: { id: { in: targetIds } }, select: { id: true, label: true } }) : []).map((t) => [t.id, t.label]))
  const total = await prisma.tag.count({ where: { kind: 'skill' } })
  const waiting = await prisma.tag.count({ where: { kind: 'skill', approvedAt: null, mergedIntoId: null } })
  return {
    items: page.map((t) => entryOut(t, counts.get(t.id), targets)),
    nextCursor: rows.length > PAGE ? String(skip + PAGE) : null,
    totals: { all: total, notApproved: waiting },
  }
}

async function loadSkill(tx, id) {
  const t = await tx.tag.findUnique({ where: { id: String(id) } })
  if (!t || t.kind !== 'skill') throw notFound()
  return t
}

/** Another skill already uses this name (its label, its slug or an old name kept as an alias). */
async function nameTaken(tx, label, exceptId) {
  const key = nameKey(label)
  const slug = tagSlug(label)
  const others = await tx.tag.findMany({ where: { kind: 'skill', id: { not: exceptId } }, select: { label: true, slug: true, searchAliases: true, mergedIntoId: true } })
  return others.some((t) => (!t.mergedIntoId && nameKey(t.label) === key) || (slug && t.slug === slug) || (t.searchAliases ?? []).includes(key))
}

/** Change what a skill is called. Its address (slug) stays; the old name is kept as an alias. */
export async function renameSkill(prisma, viewer, { id, label }) {
  requireHr(viewer)
  // Spec 0020 (AC-5): HR Lists refuses to rename to a name that breaks the skill rule.
  const rule = newTagLabel('skill', label)
  if (!rule.ok) throw new MarketplaceError(422, { error: 'invalid', field: 'label', message: rule.message })
  const clean = rule.label
  await inTransaction(prisma, async (tx) => {
    const before = await loadSkill(tx, id)
    if (before.mergedIntoId) throw conflictNamed('merged')
    if (nameKey(clean) !== nameKey(before.label) && (await nameTaken(tx, clean, before.id))) throw conflictNamed('duplicate')
    const oldKey = nameKey(before.label)
    const aliases = new Set(before.searchAliases ?? [])
    if (oldKey !== nameKey(clean)) aliases.add(oldKey)
    aliases.delete(nameKey(clean))
    const after = await tx.tag.update({ where: { id: before.id }, data: { label: clean, searchAliases: [...aliases] } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
  })
  return oneEntry(prisma, String(id))
}

/** Switch a skill off or on. A merged skill is off for good. */
export async function setSkillActive(prisma, viewer, { id, active }) {
  requireHr(viewer)
  if (typeof active !== 'boolean') throw invalid('active')
  await inTransaction(prisma, async (tx) => {
    const before = await loadSkill(tx, id)
    if (before.mergedIntoId) throw conflictNamed('merged')
    if (before.active === active) return
    const after = await tx.tag.update({ where: { id: before.id }, data: { active } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
  })
  return oneEntry(prisma, String(id))
}

/** Offer a skill a job seeker typed to everyone. One way. */
export async function approveSkill(prisma, viewer, { id }) {
  requireHr(viewer)
  await inTransaction(prisma, async (tx) => {
    const before = await loadSkill(tx, id)
    if (before.mergedIntoId) throw conflictNamed('merged')
    if (before.approvedAt) return
    // Spec 0020 (AC-5): a name that breaks the skill rule is not offered to everyone; rename it first.
    const rule = newTagLabel('skill', before.label)
    if (!rule.ok) throw new MarketplaceError(422, { error: 'invalid', field: 'label', message: `${rule.message}. Rename it before approving.` })
    const after = await tx.tag.update({ where: { id: before.id }, data: { approvedAt: new Date() } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
  })
  return oneEntry(prisma, String(id))
}

/**
 * Merge `fromId` into `intoId` (spec 0011 AC-11, skills). Every profile and job that used the first now uses the
 * second, with no double entries; the first is switched off for good and its name stays findable through the
 * second; the second is approved. One transaction, both rows locked in id order. Each profile and job that
 * changes gets its version raised, so an editor left open sees a conflict instead of undoing the merge.
 */
export async function mergeSkills(prisma, viewer, { fromId, intoId }) {
  requireHr(viewer)
  if (!fromId || !intoId || String(fromId) === String(intoId)) throw invalid('into_id')
  const moved = await inTransaction(prisma, async (tx) => {
    const ids = [String(fromId), String(intoId)].sort()
    await tx.$queryRaw`SELECT "id" FROM "tags" WHERE "id" IN (${ids[0]}::uuid, ${ids[1]}::uuid) ORDER BY "id" FOR UPDATE`
    const from = await loadSkill(tx, fromId)
    const into = await loadSkill(tx, intoId)
    if (from.mergedIntoId) throw conflictNamed('merged')
    if (into.mergedIntoId || !into.active) throw invalid('into_id')
    // Spec 0020 (AC-5): never merge into a skill whose own name breaks the rule.
    const intoRule = newTagLabel('skill', into.label)
    if (!intoRule.ok) throw new MarketplaceError(422, { error: 'invalid', field: 'into_id', message: `${intoRule.message}. Rename it before merging into it.` })

    // Profiles
    const profileRows = await tx.profileTag.findMany({ where: { tagId: from.id }, select: { id: true, profileId: true } })
    const profileIds = profileRows.map((r) => r.profileId)
    const already = new Set((profileIds.length ? await tx.profileTag.findMany({ where: { tagId: into.id, profileId: { in: profileIds } }, select: { profileId: true } }) : []).map((r) => r.profileId))
    const dupRows = profileRows.filter((r) => already.has(r.profileId)).map((r) => r.id)
    if (dupRows.length) await tx.profileTag.deleteMany({ where: { id: { in: dupRows } } })
    await tx.profileTag.updateMany({ where: { tagId: from.id }, data: { tagId: into.id } })
    if (profileIds.length) await tx.candidateProfile.updateMany({ where: { id: { in: profileIds } }, data: { version: { increment: 1 } } })

    // Jobs
    const jobRows = await tx.opportunityTag.findMany({ where: { tagId: from.id }, select: { id: true, opportunityId: true } })
    const jobIds = jobRows.map((r) => r.opportunityId)
    const onTarget = new Set((jobIds.length ? await tx.opportunityTag.findMany({ where: { tagId: into.id, opportunityId: { in: jobIds } }, select: { opportunityId: true } }) : []).map((r) => r.opportunityId))
    const dupJobRows = jobRows.filter((r) => onTarget.has(r.opportunityId)).map((r) => r.id)
    if (dupJobRows.length) await tx.opportunityTag.deleteMany({ where: { id: { in: dupJobRows } } })
    await tx.opportunityTag.updateMany({ where: { tagId: from.id }, data: { tagId: into.id } })
    if (jobIds.length) await tx.opportunity.updateMany({ where: { id: { in: jobIds } }, data: { version: { increment: 1 } } })

    const aliases = new Set([...(into.searchAliases ?? []), ...(from.searchAliases ?? []), nameKey(from.label)])
    aliases.delete(nameKey(into.label))
    const intoAfter = await tx.tag.update({ where: { id: into.id }, data: { searchAliases: [...aliases], ...(into.approvedAt ? {} : { approvedAt: new Date() }) } })
    const fromAfter = await tx.tag.update({ where: { id: from.id }, data: { active: false, mergedIntoId: into.id } })
    const actor = actorOf(viewer)
    await logChanges(tx, { actor, entityType: 'tag', entityId: from.id, before: scalarsOf(from), after: scalarsOf(fromAfter), reason: 'merge' })
    await logChanges(tx, { actor, entityType: 'tag', entityId: into.id, before: scalarsOf(into), after: scalarsOf(intoAfter), reason: 'merge' })
    return { profiles: profileIds.length, jobs: jobIds.length }
  })
  return { target: await oneEntry(prisma, String(intoId)), moved }
}
