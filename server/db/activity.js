// The activity log (spec 0006, AC-7, AC-15, calls 5 and 6). Every create, update and status change
// writes here in the same transaction as the change, so a failed log write rolls the change back (the
// error is rethrown, never swallowed). Personal fields are named without their old or new value.
//
// yzi_app may only insert and select activity_log (AC-8): the app never updates or deletes a row.
import { isPersonalField, toColumnName } from '../../netlify/lib/marketplace/personalFields.js'
import { forbidden } from './errors.js'
import { pageArgs, pageResult } from './shared.js'

/** The log's actor for a viewer: { id, kind } with kind user, hr, admin, owner or system. */
export function actorOf(viewer) {
  if (!viewer || viewer.system) return SYSTEM_ACTOR
  return { id: viewer.userId, kind: viewer.isOwner ? 'owner' : viewer.isAdmin ? 'admin' : viewer.isHr ? 'hr' : 'user' }
}
export const SYSTEM_ACTOR = Object.freeze({ id: null, kind: 'system' })

const SKIP = new Set(['id', 'createdAt', 'updatedAt', 'version'])
const DATE_ONLY = new Set(['birthDate', 'availableFrom', 'startDate', 'applyBy', 'endDate'])

/** A value as stored in old_value / new_value: dates as ISO strings, paise as integers. */
function logValue(field, v) {
  if (v === undefined || v === null) return null
  if (v instanceof Date) return DATE_ONLY.has(field) ? v.toISOString().slice(0, 10) : v.toISOString()
  if (typeof v === 'bigint') return v.toString()
  return v
}

const same = (field, a, b) => JSON.stringify(logValue(field, a)) === JSON.stringify(logValue(field, b))

/**
 * Changed fields between two plain rows (no relations; see scalarsOf in shared.js), skipping id,
 * created_at, updated_at and version. Returns [{ field, oldValue, newValue }].
 */
export function diffFields(before, after) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  const changes = []
  for (const field of keys) {
    if (SKIP.has(field)) continue
    const a = before?.[field]
    const b = after?.[field]
    if (!same(field, a, b)) changes.push({ field, oldValue: logValue(field, a), newValue: logValue(field, b) })
  }
  return changes
}

function baseRow(actor, entityType, entityId) {
  return { actorId: actor?.id ?? null, actorKind: actor?.kind ?? 'system', entityType, entityId }
}

/** One `created` row, no field. */
export function logCreate(tx, { actor, entityType, entityId, reason = null }) {
  return tx.activityLog.create({ data: { ...baseRow(actor, entityType, entityId), action: 'created', ...(reason ? { reason } : {}) } })
}

/** One row of any other action (granted, revoked, erased) with an optional field and reason. */
export function logEvent(tx, { actor, entityType, entityId, action, field = null, reason = null }) {
  return tx.activityLog.create({
    data: { ...baseRow(actor, entityType, entityId), action, ...(field ? { field } : {}), ...(reason ? { reason } : {}) },
  })
}

/**
 * One row per changed column. With `statusField`, the row for that column carries `action`
 * (status_changed or status_overridden) and `reason`; every other changed column is `updated`.
 * Without it, every row carries `action` and `reason`.
 */
export async function logChanges(tx, { actor, entityType, entityId, before, after, reason = null, action = 'updated', statusField = null }) {
  const rows = diffFields(before, after).map(({ field, oldValue, newValue }) => {
    const personal = isPersonalField(entityType, field)
    const carries = statusField ? field === statusField : true
    const row = { ...baseRow(actor, entityType, entityId), action: carries ? action : 'updated', field: toColumnName(field) }
    // Json columns take "absent" for empty; a personal value is never written (call 6).
    if (!personal && oldValue !== null) row.oldValue = oldValue
    if (!personal && newValue !== null) row.newValue = newValue
    if (carries && reason) row.reason = reason
    return row
  })
  if (rows.length) await tx.activityLog.createMany({ data: rows })
  return rows.length
}

/** AC-15: one `viewed` row before private data is shown. If it throws, the caller shows nothing. */
export function logView(tx, { actor, entityType, entityId, field }) {
  return tx.activityLog.create({ data: { ...baseRow(actor, entityType, entityId), action: 'viewed', field } })
}

/** Admin only: an entity's history, newest first. */
export async function listActivity(prisma, viewer, { entityType, entityId, cursor, limit } = {}) {
  if (!viewer?.isAdmin && !viewer?.isOwner) throw forbidden()
  const args = pageArgs({ cursor, limit })
  const where = { ...(entityType ? { entityType } : {}), ...(entityId ? { entityId } : {}) }
  const rows = await prisma.activityLog.findMany({ where, ...args })
  const items = rows.map((r) => ({
    id: r.id,
    actorId: r.actorId,
    actorKind: r.actorKind,
    entityType: r.entityType,
    entityId: r.entityId,
    action: r.action,
    field: r.field,
    oldValue: r.oldValue ?? null,
    newValue: r.newValue ?? null,
    reason: r.reason,
    createdAt: r.createdAt.toISOString(),
  }))
  return pageResult(rows, items, args.take)
}
