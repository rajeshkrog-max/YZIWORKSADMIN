// The HR Lists screen for skills and cities (spec 0011 AC-9, AC-10, AC-11).
// HR, admins and owners can look through every skill or city, see how many profiles, jobs and employers
// use it, fix its name, switch it off and on, approve a skill, add a missing town, set a missing State,
// and merge a duplicate into the entry it should have been. Shows counts only, never who uses an entry.
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { newTagLabel } from '../../netlify/lib/fields/forms.js'
import { nameKey, tagSlug } from '../../netlify/lib/marketplace/names.js'
import { canonicalState } from '../../netlify/lib/marketplace/indianStates.js'
import { placeKey } from '../../netlify/lib/marketplace/placeNames.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { MarketplaceError, conflictNamed, forbidden, invalid, notFound } from './errors.js'
import { inTransaction, scalarsOf } from './shared.js'
import { dbDedupeKey } from '../../netlify/lib/marketplace/jobImport.js'

export const LIST_VIEWS = ['all', 'not_approved', 'off', 'no_state']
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

// ---------------------------------------------------------------------------------------------
// Cities (spec 0011 AC-9, AC-10, AC-11)
// ---------------------------------------------------------------------------------------------

const cityOut = (t, counts, target) => ({
  id: t.id,
  kind: 'city',
  label: t.label,
  slug: t.slug,
  state: t.state ?? null,
  active: t.active,
  sourceCode: t.sourceCode ?? null,
  aliases: t.searchAliases ?? [],
  mergedInto: t.mergedIntoId ? { id: t.mergedIntoId, label: target?.get(t.mergedIntoId) ?? null } : null,
  profiles: counts?.profiles ?? 0,
  jobs: counts?.jobs ?? 0,
  employers: counts?.employers ?? 0,
})

async function cityCountsFor(db, ids) {
  const counts = new Map(ids.map((id) => [id, { profiles: 0, jobs: 0, employers: 0 }]))
  if (!ids.length) return counts
  const profiles = await db.candidateProfile.groupBy({ by: ['cityTagId'], where: { cityTagId: { in: ids } }, _count: { _all: true } })
  const jobs = await db.opportunity.groupBy({ by: ['cityTagId'], where: { cityTagId: { in: ids } }, _count: { _all: true } })
  const employers = await db.employer.groupBy({ by: ['cityTagId'], where: { cityTagId: { in: ids } }, _count: { _all: true } })
  for (const r of profiles) if (r.cityTagId) counts.get(r.cityTagId).profiles = r._count._all
  for (const r of jobs) if (r.cityTagId) counts.get(r.cityTagId).jobs = r._count._all
  for (const r of employers) if (r.cityTagId) counts.get(r.cityTagId).employers = r._count._all
  return counts
}

async function oneCityEntry(db, id) {
  const t = await db.tag.findUnique({ where: { id } })
  if (!t || t.kind !== 'city') throw notFound()
  const counts = await cityCountsFor(db, [t.id])
  const target = t.mergedIntoId ? new Map([[t.mergedIntoId, (await db.tag.findUnique({ where: { id: t.mergedIntoId } }))?.label]]) : null
  return cityOut(t, counts.get(t.id), target)
}

async function loadCity(tx, id) {
  const t = await tx.tag.findUnique({ where: { id: String(id) } })
  if (!t || t.kind !== 'city') throw notFound()
  return t
}

async function cityNameTaken(tx, label, state, exceptId = null) {
  const key = placeKey(label)
  const others = await tx.tag.findMany({
    where: { kind: 'city', ...(state ? { state } : {}), ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { label: true, searchAliases: true, mergedIntoId: true },
  })
  return others.some((t) => (!t.mergedIntoId && placeKey(t.label) === key) || (t.searchAliases ?? []).some((a) => placeKey(a) === key))
}

/** Cities for the Lists screen. views: all, off, no_state; optional state filter. */
export async function listCityEntries(prisma, viewer, { q, state, view = 'all', cursor } = {}) {
  requireHr(viewer)
  if (!['all', 'off', 'no_state'].includes(view)) throw invalid('view')
  let stateFilter = null
  if (state) {
    stateFilter = canonicalState(state)
    if (!stateFilter) throw invalid('state')
  }
  const text = String(q ?? '').trim().slice(0, 60)
  const skip = Math.max(Number.parseInt(cursor, 10) || 0, 0)
  const where = {
    kind: 'city',
    ...(view === 'off' ? { active: false } : {}),
    ...(view === 'no_state' ? { state: null, mergedIntoId: null } : {}),
    ...(stateFilter ? { state: stateFilter } : {}),
    ...(text ? { OR: [{ label: { contains: text, mode: 'insensitive' } }, { searchAliases: { has: placeKey(text) } }] } : {}),
  }
  const rows = await prisma.tag.findMany({
    where,
    orderBy: [{ label: 'asc' }, { id: 'asc' }],
    take: PAGE + 1,
    skip,
  })
  const page = rows.slice(0, PAGE)
  const counts = await cityCountsFor(prisma, page.map((t) => t.id))
  const targetIds = [...new Set(page.map((t) => t.mergedIntoId).filter(Boolean))]
  const targets = new Map((targetIds.length ? await prisma.tag.findMany({ where: { id: { in: targetIds } }, select: { id: true, label: true } }) : []).map((t) => [t.id, t.label]))
  const total = await prisma.tag.count({ where: { kind: 'city' } })
  const noState = await prisma.tag.count({ where: { kind: 'city', state: null, mergedIntoId: null } })
  return {
    items: page.map((t) => cityOut(t, counts.get(t.id), targets)),
    nextCursor: rows.length > PAGE ? String(skip + PAGE) : null,
    totals: { all: total, noState },
  }
}

/** Add a missing town (spec 0011 AC-10). Duplicate name/alias in the same State is refused (409). */
export async function createCityEntry(prisma, viewer, { label, state }) {
  requireHr(viewer)
  const rule = newTagLabel('city', label)
  if (!rule.ok) throw new MarketplaceError(422, { error: 'invalid', field: 'label', message: rule.message })
  const cleanState = canonicalState(state)
  if (!cleanState) throw new MarketplaceError(422, { error: 'invalid', field: 'state', message: 'Please pick a valid State or Union Territory.' })
  const clean = rule.label
  const id = await inTransaction(prisma, async (tx) => {
    if (await cityNameTaken(tx, clean, cleanState)) throw conflictNamed('duplicate')
    let slug = tagSlug(clean) || `city_${Date.now()}`
    const taken = await tx.tag.findUnique({ where: { kind_slug: { kind: 'city', slug } } })
    if (taken) slug = `${slug}_${tagSlug(cleanState)}`
    const finalTaken = await tx.tag.findUnique({ where: { kind_slug: { kind: 'city', slug } } })
    if (finalTaken) slug = `${slug}_${Date.now().toString(36)}`
    const row = await tx.tag.create({ data: { kind: 'city', slug, label: clean, state: cleanState, active: true } })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: row.id, reason: 'hr_lists' })
    return row.id
  })
  return oneCityEntry(prisma, id)
}

/** Rename a city, keeping its slug and adding its old name to searchAliases. */
export async function renameCity(prisma, viewer, { id, label }) {
  requireHr(viewer)
  const rule = newTagLabel('city', label)
  if (!rule.ok) throw new MarketplaceError(422, { error: 'invalid', field: 'label', message: rule.message })
  const clean = rule.label
  await inTransaction(prisma, async (tx) => {
    const before = await loadCity(tx, id)
    if (before.mergedIntoId) throw conflictNamed('merged')
    if (placeKey(clean) !== placeKey(before.label) && (await cityNameTaken(tx, clean, before.state, before.id))) {
      throw conflictNamed('duplicate')
    }
    const oldKey = placeKey(before.label)
    const aliases = new Set(before.searchAliases ?? [])
    if (oldKey && oldKey !== placeKey(clean)) aliases.add(oldKey)
    aliases.delete(placeKey(clean))
    const after = await tx.tag.update({ where: { id: before.id }, data: { label: clean, searchAliases: [...aliases] } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
  })
  return oneCityEntry(prisma, String(id))
}

/** Switch a city off or on. A merged city is off for good. */
export async function setCityActive(prisma, viewer, { id, active }) {
  requireHr(viewer)
  if (typeof active !== 'boolean') throw invalid('active')
  await inTransaction(prisma, async (tx) => {
    const before = await loadCity(tx, id)
    if (before.mergedIntoId) throw conflictNamed('merged')
    if (before.active === active) return
    const after = await tx.tag.update({ where: { id: before.id }, data: { active } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
  })
  return oneCityEntry(prisma, String(id))
}

/** Set the State on a city that has none (spec 0011 AC-10). A wrong State is fixed by merge. */
export async function setCityState(prisma, viewer, { id, state }) {
  requireHr(viewer)
  const cleanState = canonicalState(state)
  if (!cleanState) throw new MarketplaceError(422, { error: 'invalid', field: 'state', message: 'Please pick a valid State or Union Territory.' })
  await inTransaction(prisma, async (tx) => {
    const before = await loadCity(tx, id)
    if (before.mergedIntoId) throw conflictNamed('merged')
    if (before.state) {
      throw new MarketplaceError(422, { error: 'invalid', field: 'state', message: 'This city already has a State. Merge it into the right city instead.' })
    }
    if (await cityNameTaken(tx, before.label, cleanState, before.id)) throw conflictNamed('duplicate')
    const after = await tx.tag.update({ where: { id: before.id }, data: { state: cleanState } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
  })
  return oneCityEntry(prisma, String(id))
}

/**
 * Merge city `fromId` into `intoId` (spec 0011 AC-11). Moves profiles, jobs, employers and extra city tags.
 * Same-state rule (a city with no State may merge into any active city). Refuses with 409 merge_conflict
 * naming job refs if the merge would create two identical live jobs (same company, title and city).
 */
export async function mergeCities(prisma, viewer, { fromId, intoId }) {
  requireHr(viewer)
  if (!fromId || !intoId || String(fromId) === String(intoId)) throw invalid('into_id')
  const moved = await inTransaction(prisma, async (tx) => {
    const ids = [String(fromId), String(intoId)].sort()
    await tx.$queryRaw`SELECT "id" FROM "tags" WHERE "id" IN (${ids[0]}::uuid, ${ids[1]}::uuid) ORDER BY "id" FOR UPDATE`
    const from = await loadCity(tx, fromId)
    const into = await loadCity(tx, intoId)
    if (from.mergedIntoId) throw conflictNamed('merged')
    if (into.mergedIntoId || !into.active) throw invalid('into_id')
    if (from.state && into.state && from.state !== into.state) {
      throw new MarketplaceError(422, { error: 'invalid', field: 'into_id', message: `Cities can only be merged inside the same State (${from.state}).` })
    }

    // Check for duplicate live jobs (same companyName, title, city) before writing anything.
    const liveFrom = await tx.opportunity.findMany({
      where: { cityTagId: from.id, status: { notIn: ['closed', 'rejected'] } },
      select: { id: true, ref: true, companyName: true, title: true },
    })
    const liveInto = await tx.opportunity.findMany({
      where: { cityTagId: into.id, status: { notIn: ['closed', 'rejected'] } },
      select: { id: true, ref: true, companyName: true, title: true },
    })
    const intoByKey = new Map(liveInto.map((j) => [dbDedupeKey(j.companyName, j.title, into.id), j.ref]))
    const conflicts = []
    for (const j of liveFrom) {
      const hitRef = intoByKey.get(dbDedupeKey(j.companyName, j.title, into.id))
      if (hitRef) conflicts.push([j.ref, hitRef])
    }
    if (conflicts.length) {
      const refs = [...new Set(conflicts.flat())].sort((a, b) => a - b)
      throw new MarketplaceError(409, {
        error: 'merge_conflict',
        refs,
        message: `Cannot merge: jobs ${refs.map((r) => `#${r}`).join(', ')} would become duplicates. Close or rename one first.`,
      })
    }

    const profiles = await tx.candidateProfile.updateMany({ where: { cityTagId: from.id }, data: { cityTagId: into.id, version: { increment: 1 } } })
    const jobs = await tx.opportunity.updateMany({ where: { cityTagId: from.id }, data: { cityTagId: into.id, version: { increment: 1 } } })
    const employers = await tx.employer.updateMany({ where: { cityTagId: from.id }, data: { cityTagId: into.id, version: { increment: 1 } } })

    const extraRows = await tx.opportunityTag.findMany({ where: { tagId: from.id }, select: { id: true, opportunityId: true } })
    const extraOppIds = extraRows.map((r) => r.opportunityId)
    const onTarget = new Set((extraOppIds.length ? await tx.opportunityTag.findMany({ where: { tagId: into.id, opportunityId: { in: extraOppIds } }, select: { opportunityId: true } }) : []).map((r) => r.opportunityId))
    const dupExtra = extraRows.filter((r) => onTarget.has(r.opportunityId)).map((r) => r.id)
    if (dupExtra.length) await tx.opportunityTag.deleteMany({ where: { id: { in: dupExtra } } })
    await tx.opportunityTag.updateMany({ where: { tagId: from.id }, data: { tagId: into.id } })

    const aliases = new Set([...(into.searchAliases ?? []), ...(from.searchAliases ?? []), placeKey(from.label)].filter(Boolean))
    aliases.delete(placeKey(into.label))
    const intoAfter = await tx.tag.update({ where: { id: into.id }, data: { searchAliases: [...aliases] } })
    const fromAfter = await tx.tag.update({ where: { id: from.id }, data: { active: false, mergedIntoId: into.id } })
    const actor = actorOf(viewer)
    await logChanges(tx, { actor, entityType: 'tag', entityId: from.id, before: scalarsOf(from), after: scalarsOf(fromAfter), reason: 'merge' })
    await logChanges(tx, { actor, entityType: 'tag', entityId: into.id, before: scalarsOf(into), after: scalarsOf(intoAfter), reason: 'merge' })
    return { profiles: profiles.count, jobs: jobs.count, employers: employers.count }
  })
  return { target: await oneCityEntry(prisma, String(intoId)), moved }
}
