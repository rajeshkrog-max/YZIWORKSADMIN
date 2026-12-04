// The shared tag list (spec 0006): engagement types, skills, industries, cities, languages. Tags are
// never deleted, only deactivated; a tag used on a row must be active and of the kind that column
// expects, which the repositories check here (rules across tables are not database checks, call 2).
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { conflict, forbidden, invalid, isUniqueViolation, notFound } from './errors.js'
import { inTransaction, textOrNull } from './shared.js'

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
      const tag = await tx.tag.create({ data: { kind, slug, label: cleanLabel, state: textOrNull(state), sortOrder } })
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
    const after = await tx.tag.update({ where: { id: before.id }, data: { active } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: before.id, before, after })
    return tagOut(after)
  })
}
