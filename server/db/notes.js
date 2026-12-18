// Internal notes (spec 0006, spec 0012 call 17): admins only, append only (the database refuses UPDATE and
// DELETE for the app). Opening notes writes a `viewed` row; adding one writes `note_added` on the record
// it is about, without the text.
import { actorOf, logEvent, logView } from './activity.js'
import { forbidden, invalid, notFound } from './errors.js'
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { inTransaction, pageArgs, pageResult } from './shared.js'

const MODELS = {
  candidate_profile: 'candidateProfile',
  employer: 'employer',
  opportunity: 'opportunity',
  application: 'application',
  engagement: 'engagement',
}
const MAX_BODY = 2000

async function subject(db, entityType, entityId) {
  const model = MODELS[entityType]
  if (!model) throw invalid('entity_type')
  if (!/^[0-9a-fA-F-]{36}$/.test(String(entityId ?? ''))) throw invalid('entity_id')
  const row = await db[model].findUnique({ where: { id: String(entityId) }, select: { id: true } })
  if (!row) throw notFound()
  return row.id
}

export async function addNote(prisma, viewer, { entityType, entityId, body }) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const text = String(body ?? '').trim()
  if (!text || text.length > MAX_BODY) throw invalid('body')
  return inTransaction(prisma, async (tx) => {
    const id = await subject(tx, entityType, entityId)
    const note = await tx.note.create({ data: { entityType, entityId: id, authorId: viewer.userId, body: text } })
    await logEvent(tx, { actor: actorOf(viewer), entityType, entityId: id, action: 'note_added' })
    return { id: note.id, body: note.body, authorId: note.authorId, createdAt: note.createdAt.toISOString() }
  })
}

export async function listNotes(prisma, viewer, { entityType, entityId, cursor }) {
  if (!isAdminViewer(viewer)) throw forbidden()
  return inTransaction(prisma, async (tx) => {
    const id = await subject(tx, entityType, entityId)
    await logView(tx, { actor: actorOf(viewer), entityType, entityId: id, field: 'notes' })
    const args = pageArgs({ cursor })
    const rows = await tx.note.findMany({ where: { entityType, entityId: id }, include: { author: { select: { name: true, email: true } } }, ...args })
    return pageResult(rows, rows.map((n) => ({ id: n.id, body: n.body, author: n.author.name || n.author.email, createdAt: n.createdAt.toISOString() })), args.take)
  })
}
