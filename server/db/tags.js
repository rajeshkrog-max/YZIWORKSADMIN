// The shared tag list (spec 0006): engagement types, skills, industries, cities, languages. Tags are
// never deleted, only deactivated; a tag used on a row must be active and of the kind that column
// expects, which the repositories check here (rules across tables are not database checks, call 2).
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { MarketplaceError, conflict, conflictNamed, forbidden, invalid, isUniqueViolation, notFound } from './errors.js'
import { inTransaction, textOrNull } from './shared.js'
import { randomBytes } from 'node:crypto'
import { nameKey, tagSlug } from '../../netlify/lib/marketplace/names.js'
import { JD_LIMITS } from '../../netlify/lib/marketplace/jdDraft.js'
import { newTagLabel } from '../../netlify/lib/fields/forms.js'

export const TAG_KINDS = ['engagement_type', 'skill', 'industry', 'city', 'language']

const tagOut = (t) => ({ id: t.id, kind: t.kind, slug: t.slug, label: t.label, state: t.state ?? null, sortOrder: t.sortOrder })

/** Active tags of one kind, in their sort order. Anyone may read. */
export async function listTags(prisma, { kind } = {}) {
  if (kind && !TAG_KINDS.includes(kind)) throw invalid('kind')
  const rows = await prisma.tag.findMany({
    where: { active: true, ...(kind ? { kind } : {}) },
    orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { label: 'asc' }],
  })
  return rows.map(tagOut)
}

/**
 * Every id must be an active tag of `kind`, else 422 invalid naming `field`. Returns the tags in the
 * order given. Duplicates are refused too.
 */
export async function assertTags(tx, tagIds, kind, field = 'tag_ids') {
  const ids = (tagIds ?? []).map(String)
  if (new Set(ids).size !== ids.length) throw invalid(field)
  if (!ids.length) return []
  const rows = await tx.tag.findMany({ where: { id: { in: ids } } })
  if (rows.length !== ids.length || rows.some((t) => !t.active || t.kind !== kind)) throw invalid(field)
  const byId = new Map(rows.map((t) => [t.id, t]))
  return ids.map((id) => byId.get(id))
}

/** One optional tag id, checked like assertTags. Returns the tag or null. */
export async function assertTag(tx, tagId, kind, field) {
  if (tagId == null || tagId === '') return null
  const [tag] = await assertTags(tx, [tagId], kind, field)
  return tag
}

const SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/

export async function createTag(prisma, viewer, { kind, slug, label, state, sortOrder = 0 }) {
  if (!isAdminViewer(viewer)) throw forbidden()
  if (!TAG_KINDS.includes(kind)) throw invalid('kind')
  if (!SLUG.test(String(slug ?? ''))) throw invalid('slug')
  const cleanLabel = textOrNull(label)
  if (!cleanLabel) throw invalid('label')
  if (!Number.isInteger(sortOrder)) throw invalid('sort_order')
  try {
    return await inTransaction(prisma, async (tx) => {
      const tag = await tx.tag.create({ data: { kind, slug, label: cleanLabel, state: textOrNull(state), sortOrder, ...(kind === 'skill' ? { approvedAt: new Date() } : {}) } })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: tag.id })
      return tagOut(tag)
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

export async function setTagActive(prisma, viewer, { id, active }) {
  if (!isAdminViewer(viewer)) throw forbidden()
  if (typeof active !== 'boolean') throw invalid('active')
  return inTransaction(prisma, async (tx) => {
    const before = await tx.tag.findUnique({ where: { id: String(id) } })
    if (!before) throw notFound()
    if (before.mergedIntoId) throw conflictNamed('merged') // a merged tag is off for good (spec 0011)
    const after = await tx.tag.update({ where: { id: before.id }, data: { active } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before, after })
    return tagOut(after)
  })
}

/**
 * The AI's skill names split by what a save would do with each (spec 0009 AC-4, AC-7): an existing tag
 * to tick, a new name that tagsFromNames will accept, or one it would refuse (characters we cannot
 * save, or a switched off tag). Matches the way tagsFromNames does, so an offered name always saves.
 */
export function sortSkillNames(names, skillTags) {
  // Old names of a renamed or merged skill (HR Lists screen) lead to the skill that now carries them.
  const live = skillTags.filter((t) => !t.mergedIntoId)
  const byKey = new Map([...live.flatMap((t) => (t.searchAliases ?? []).map((a) => [a, t])), ...live.map((t) => [nameKey(t.label), t])])
  const bySlug = new Map(skillTags.map((t) => [t.slug, t]))
  const ids = new Set()
  const fresh = new Map()
  const leftOut = []
  // Spec 0020 (AC-5, AC-13): a new name that breaks the skill rule is flagged with the reason, for HR to fix.
  const flagged = []
  for (const name of names) {
    const rule = newTagLabel('skill', name)
    const label = rule.ok ? rule.label : null
    const found = byKey.get(nameKey(name)) ?? (label ? bySlug.get(tagSlug(label)) : undefined)
    if (found?.active) ids.add(found.id)
    else if (found) leftOut.push(name)
    else if (!label) flagged.push({ name: String(name ?? ''), message: rule.message })
    else fresh.set(tagSlug(label) || nameKey(label), label)
  }
  return { tagIds: [...ids], newNames: [...fresh.values()], leftOut, flagged }
}

/**
 * New city and skill tags typed by HR or a candidate (spec 0009 AC-7, spec 0010): safe labels, reusing a tag
 * with the same name (case and spaces ignored). An inactive same-name tag is refused.
 */
export async function tagsFromNames(tx, viewer, kind, names, reason = 'intake') {
  const out = []
  if (!names.length) return out
  const existing = await tx.tag.findMany({ where: { kind } })
  const byId = new Map(existing.map((t) => [t.id, t]))
  // A merged tag is only a pointer: its name leads to the tag it was merged into (spec 0011). Old names of a
  // renamed or merged skill are aliases on the tag that carries them now.
  const live = existing.filter((t) => !t.mergedIntoId)
  const byKey = new Map([...live.flatMap((t) => (t.searchAliases ?? []).map((a) => [a, t])), ...live.map((t) => [nameKey(t.label), t])])
  const bySlug = new Map(existing.map((t) => [t.slug, t]))
  const resolve = (tag) => {
    let t = tag
    for (let hops = 0; t?.mergedIntoId && hops < 5; hops += 1) t = byId.get(t.mergedIntoId) ?? t
    return t
  }
  for (const name of names) {
    // Spec 0020 (AC-5): the shared skill or city rule; the refusal names the field and says why.
    const rule = newTagLabel(kind, name)
    if (!rule.ok) throw new MarketplaceError(422, { error: 'invalid', field: kind === 'city' ? 'new_cities' : 'new_skills', message: rule.message })
    const label = rule.label
    const found = resolve(byKey.get(nameKey(label)) ?? bySlug.get(tagSlug(label)))
    if (found) {
      if (!found.active) throw invalid(kind === 'city' ? 'new_cities' : 'new_skills')
      out.push(found)
      continue
    }
    // Spec 0013 AC-8: a skill typed by HR or an admin is approved at once; one typed by a job seeker waits
    // (offered only to them) until it is on a public job or approved.
    const approvedAt = kind === 'skill' && viewer?.canManageJobs ? new Date() : null
    const tag = await tx.tag.create({ data: { kind, slug: tagSlug(label) || `${kind}_${randomBytes(4).toString('hex')}`, label, active: true, approvedAt } })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: tag.id, reason })
    byKey.set(nameKey(label), tag)
    out.push(tag)
  }
  return out
}

/** `newCities` and `newSkills` from a request body: arrays, at most one new city and 5 new skills (spec 0009, 0010). */
export function newTagNames(input) {
  const newCities = Array.isArray(input?.newCities) ? input.newCities : []
  const newSkills = Array.isArray(input?.newSkills) ? input.newSkills : []
  if (newSkills.length > JD_LIMITS.maxNewTags || newCities.length > 1) throw invalid('new_tags')
  return { newCities, newSkills }
}
