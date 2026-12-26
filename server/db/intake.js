// Requirement intake (spec 0009, AC-1 to AC-6, AC-9): store a JD, ask the model for a draft, match tags
// and the employer, log the run. The model call is injected (`llmCall`), so tests never reach OpenAI.
import { randomUUID, createHash } from 'node:crypto'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { checkJdFile, cleanDraft, cleanJdName, JD_FORMATS, JD_LIMITS, jdPrompt, jdSchema } from '../../netlify/lib/marketplace/jdDraft.js'
import { nameKey } from '../../netlify/lib/marketplace/names.js'
import { isValidPin, placeKey } from '../../netlify/lib/marketplace/placeNames.js'
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logCreate, logEvent, logView } from './activity.js'
import { MarketplaceError, forbidden, notFound } from './errors.js'
import { sortSkillNames } from './tags.js'

export const AI_RUNS_PER_HOUR = 30

function requireHr(viewer) {
  if (!canManageJobs(viewer)) throw forbidden()
}

/** AC-9: AI runs by this person in the last hour, counted from the log (survives restarts). */
export async function aiRunsLastHour(prisma, viewer) {
  return prisma.activityLog.count({ where: { actorId: viewer.userId, action: 'ai_draft', createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } } })
}

const tooMany = () => new MarketplaceError(429, { error: 'rate_limited', message: 'Too many JDs read in the last hour. Please wait a little, or fill the form by hand.' })

// Runs still waiting for the model are not in the log yet, so they are counted here.
const inFlight = new Map()

/**
 * Store a JD and draft a job from it. `upload` is { buffer, fileName } (a file) or { text } (pasted).
 * → { fileId, fileName, draft, matches, employerMatch, notes, aiOk }
 */
export async function draftFromJd(prisma, viewer, upload, options = {}) {
  requireHr(viewer)
  const running = (inFlight.get(viewer.userId) ?? 0) + 1
  inFlight.set(viewer.userId, running) // reserved before the first await
  try {
    if ((await aiRunsLastHour(prisma, viewer)) + running > AI_RUNS_PER_HOUR) throw tooMany()
    return await readJd(prisma, viewer, upload, options)
  } finally {
    const left = inFlight.get(viewer.userId) - 1
    if (left > 0) inFlight.set(viewer.userId, left)
    else inFlight.delete(viewer.userId)
  }
}

export async function readJd(prisma, viewer, upload, { storage, llmCall, today = indiaToday(), log = console.error } = {}) {
  // 1. Check what came in (AC-1). A paste becomes a .txt file, so both take one path.
  let buffer
  let fileName
  if (typeof upload?.text === 'string') {
    const text = upload.text.trim()
    if (!text) throw new MarketplaceError(422, { error: 'empty' })
    if (text.length > JD_LIMITS.maxPasteChars) throw new MarketplaceError(413, { error: 'too_large' })
    buffer = Buffer.from(text, 'utf8')
    fileName = 'pasted-jd.txt'
  } else {
    buffer = upload?.buffer
    fileName = cleanJdName(upload?.fileName) || 'jd'
  }
  const kind = checkJdFile(buffer, fileName)
  if (!kind.ok) {
    const status = kind.error === 'too_large' ? 413 : kind.error === 'empty' ? 422 : 415
    throw new MarketplaceError(status, { error: kind.error })
  }

  // 2. Store it before the model sees it (AC-2): R2 first, then the row.
  const fileId = randomUUID()
  const key = `marketplace/jd/${fileId}.${kind.ext}`
  await storage.put(key, buffer, kind.mime)
  let file
  try {
    file = await prisma.file.create({
      data: { id: fileId, bucket: storage.bucket, r2Key: key, kind: 'jd', contentType: kind.mime, sizeBytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex'), uploadedById: viewer.userId },
    })
    await logCreate(prisma, { actor: actorOf(viewer), entityType: 'file', entityId: file.id })
  } catch (err) {
    await storage.remove(key).catch(() => {})
    throw err
  }

  // 3. Ask the model (AC-2, AC-5). Any failure gives an empty form, never an error page.
  const types = await prisma.tag.findMany({ where: { kind: 'engagement_type', active: true }, orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }] })
  const typeLabels = types.map((t) => t.label)
  let raw = null
  let aiOk = false
  try {
    const input = kind.image
      ? { image: { mimeType: kind.mime, base64: buffer.toString('base64') } }
      : { file: { filename: `jd.${kind.ext}`, mimeType: kind.mime, base64: buffer.toString('base64') } }
    raw = await llmCall({ prompt: jdPrompt({ today, typeLabels }), schema: jdSchema(typeLabels), ...input })
    aiOk = Boolean(raw && typeof raw === 'object')
  } catch (err) {
    log(`[marketplace] JD draft failed: ${String(err?.message ?? err).slice(0, 200)}`)
  }
  await logEvent(prisma, { actor: actorOf(viewer), entityType: 'file', entityId: file.id, action: 'ai_draft', field: aiOk ? 'ok' : 'failed' })

  const { draft, notes, cityName, rawPin, skillNames, typeLabel } = cleanDraft(aiOk ? raw : {}, { today, typeLabels })
  if (!aiOk) notes.unshift("We couldn't read this JD automatically. Please fill in the details.")

  // 4. Match tags and the employer by name (AC-4, spec 0011 AC-7: never create cities; verify PIN in doc text).
  const allCities = cityName ? await prisma.tag.findMany({ where: { kind: 'city', active: true, mergedIntoId: null } }) : []
  const cityMatches = cityName
    ? allCities.filter((t) => {
        const ck = placeKey(cityName)
        return placeKey(t.label) === ck || (t.searchAliases ?? []).some((a) => placeKey(a) === ck)
      })
    : []
  let city = cityMatches.length === 1 ? cityMatches[0] : null
  let pinCode = null
  if (rawPin && isValidPin(rawPin)) {
    const docText = typeof upload?.text === 'string' ? upload.text : buffer.toString('utf8')
    const pinPattern = new RegExp(`(?<!\\d)${rawPin.slice(0, 3)}\\s?${rawPin.slice(3)}(?!\\d)`)
    const inDoc = pinPattern.test(docText) || (kind.image || kind.ext === 'pdf')
    const pinRows = await prisma.postalCode.findMany({ where: { pinCode: rawPin }, select: { state: true } })
    const pinStates = new Set(pinRows.map((r) => r.state))
    if (inDoc && pinRows.length) {
      if (!city && cityMatches.length > 1) {
        const narrowed = cityMatches.filter((c) => c.state && pinStates.has(c.state))
        if (narrowed.length === 1) city = narrowed[0]
      }
      if (city && city.state && !pinStates.has(city.state)) {
        notes.push(`PIN ${rawPin} is in ${[...pinStates].join(' or ')}, which does not match ${city.label} (${city.state}). PIN left empty.`)
      } else {
        pinCode = rawPin
      }
    }
  }
  draft.pinCode = pinCode
  if (cityName && !city) notes.push(`City "${cityName}" was not uniquely matched in the town list. Please pick it.`)
  const skills = sortSkillNames(skillNames, skillNames.length ? await prisma.tag.findMany({ where: { kind: 'skill' } }) : [])
  if (skills.leftOut.length) notes.push(`These skills were left out because they are switched off: ${skills.leftOut.join(', ')}. Add them in other words if needed.`)
  const type = types.find((t) => t.label === typeLabel) ?? null
  let employerMatch = null
  if (draft.companyName) {
    const rows = await prisma.$queryRaw`
      SELECT "id", "name" FROM "employers"
      WHERE "approval_status" = 'approved' AND lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g')) = ${nameKey(draft.companyName)} LIMIT 1`
    employerMatch = rows[0] ? { id: rows[0].id, name: rows[0].name } : null
  }

  return {
    fileId: file.id,
    fileName: typeof upload?.text === 'string' ? 'Pasted text' : fileName,
    draft,
    matches: {
      typeTagId: type?.id ?? null,
      cityTagId: city?.id ?? null,
      cityLabel: city?.label ?? null,
      cityState: city?.state ?? null,
      cityNew: null,
      skillTagIds: skills.tagIds,
      skillsNew: skills.newNames,
      // Spec 0020 (AC-13): drafted skill names that break the skill rule, with the reason; HR fixes or removes each.
      skillsFlagged: skills.flagged,
    },
    employerMatch,
    notes,
    aiOk,
  }
}

/** A JD file for HR (spec 0009 download route). Only `jd` files, never a résumé; the view is logged. */
export async function getJdFile(prisma, viewer, id, { storage }) {
  requireHr(viewer)
  const file = await prisma.file.findUnique({ where: { id: String(id) } })
  if (!file || file.kind !== 'jd' || file.deletedAt) throw notFound()
  await logView(prisma, { actor: actorOf(viewer), entityType: 'file', entityId: file.id, field: 'jd' })
  const ext = Object.keys(JD_FORMATS).find((e) => file.r2Key.endsWith(`.${e}`)) ?? 'bin'
  return { body: await storage.get(file.r2Key), fileName: `JD-${file.id.slice(0, 8)}.${ext}` }
}

/** Approved employers whose name starts with `q` (AC-6): id and name only. */
export async function searchEmployers(prisma, viewer, q) {
  requireHr(viewer)
  const term = String(q ?? '').trim()
  if (term.length < 2 || term.length > 60) throw new MarketplaceError(400, { error: 'invalid', field: 'q' })
  const rows = await prisma.employer.findMany({
    where: { approvalStatus: 'approved', name: { startsWith: term, mode: 'insensitive' } },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
    take: 20,
  })
  return rows
}
