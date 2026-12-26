// Bulk job import, the writing half (spec 0007, AC-4 to AC-9, call 8). HR, admins and owners only.
//
// One transaction for the whole file: if it fails or the server restarts midway, nothing is saved and no
// run is stored. Inside it, imports run one at a time (a transaction scoped advisory lock; a second import
// waits up to 2 s, then 429 import_busy). Valid rows are saved even when others fail (partial success
// at the row level). Every job starts active, hidden and `open`; `masked` comes from the row.
//
// Duplicates: rows that match a live job (same company, title and city, as the database computes the key)
// fail with "Duplicate of job #<ref>"; inserts use ON CONFLICT DO NOTHING, so a job that appeared
// meanwhile also becomes a duplicate failure instead of an error.
import { randomBytes } from 'node:crypto'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { decodeCsv, dbDedupeKey, ImportFileError, readSheet, topFailures, validateRows } from '../../netlify/lib/marketplace/jobImport.js'
import { cleanUploadName } from '../../netlify/lib/marketplace/jobImportRules.js'
import { looseKey, nameKey, tagSlug } from '../../netlify/lib/marketplace/names.js'
import { opportunitySlug } from '../../netlify/lib/marketplace/slug.js'
import { toCsv } from '../../netlify/lib/marketplace/csvSafe.js'
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logCreate } from './activity.js'
import { MarketplaceError, forbidden, notFound } from './errors.js'
import { inTransaction, pageArgs, pageResult } from './shared.js'

const IMPORT_LOCK_KEY = 7_007_001 // pg_advisory_xact_lock key for "a job import is running"
const BATCH = 500
const LOCK_WAIT_MS = 2000

/** A UUID version 7 (time ordered), as the rest of the model uses (Prisma's uuid(7)). */
export function uuidv7(now = Date.now()) {
  const b = randomBytes(16)
  let ts = BigInt(now)
  for (let i = 5; i >= 0; i--) {
    b[i] = Number(ts & 0xffn)
    ts >>= 8n
  }
  b[6] = (b[6] & 0x0f) | 0x70
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function takeImportLock(tx) {
  const until = Date.now() + LOCK_WAIT_MS
  for (;;) {
    const [row] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(${IMPORT_LOCK_KEY}::bigint) AS ok`
    if (row?.ok) return
    if (Date.now() >= until) throw new MarketplaceError(429, { error: 'import_busy' })
    await sleep(200)
  }
}

/** Every tag of the kinds the import uses and every employer, as the maps validateRows wants. */
async function loadLookups(tx, rows = []) {
  const tags = await tx.tag.findMany({ where: { kind: { in: ['engagement_type', 'city', 'skill'] } } })
  const engagementTypes = new Map()
  const cities = new Map()
  const cityList = []
  const skills = new Map()
  const bySlug = { city: new Map(), skill: new Map() }
  for (const t of tags) {
    const entry = { id: t.id, active: t.active, label: t.label, state: t.state ?? null, slug: t.slug, searchAliases: t.searchAliases ?? [] }
    if (t.kind === 'engagement_type') {
      engagementTypes.set(looseKey(t.slug), entry)
      engagementTypes.set(looseKey(t.label), entry)
    } else {
      const map = t.kind === 'city' ? cities : skills
      bySlug[t.kind].set(t.slug, entry)
      if (t.mergedIntoId) continue // a merged tag is only a pointer; its name is an alias of the tag it joined
      if (t.kind === 'city') cityList.push(entry)
      if (!map.has(nameKey(t.label))) map.set(nameKey(t.label), entry)
      if (!map.has(nameKey(t.slug))) map.set(nameKey(t.slug), entry)
    }
  }
  // Old names of renamed or merged skills lead to the skill that carries them now (after the labels, so a label wins).
  for (const t of tags) {
    if (t.kind === 'skill' && !t.mergedIntoId) for (const a of t.searchAliases ?? []) if (!skills.has(a)) skills.set(a, { id: t.id, active: t.active, label: t.label })
  }
  const employerRows = await tx.employer.findMany({ select: { id: true, name: true, approvalStatus: true } })
  const employers = new Map(employerRows.map((e) => [nameKey(e.name), { id: e.id, name: e.name, approvalStatus: e.approvalStatus }]))
  const pins = [...new Set(rows.map((r) => String(r.cells?.pincode ?? '').replace(/\s/g, '')).filter((p) => /^[1-9][0-9]{5}$/.test(p)))]
  const postalCodes = new Map()
  if (pins.length) {
    const pinRows = await tx.postalCode.findMany({ where: { pinCode: { in: pins } } })
    for (const pr of pinRows) {
      if (!postalCodes.has(pr.pinCode)) postalCodes.set(pr.pinCode, [])
      postalCodes.get(pr.pinCode).push(pr)
    }
  }
  return { engagementTypes, cities, cityList, skills, employers, bySlug, postalCodes }
}

/** Create the new city or skill tags (or reuse one whose slug already exists). → Map(newKey → { id, label }) */
async function createTags(tx, viewer, kind, wanted, bySlug) {
  const made = new Map()
  for (const [key, label] of wanted) {
    let slug = tagSlug(label) || `${kind}_${randomBytes(4).toString('hex')}`
    const existing = bySlug.get(slug)
    if (existing) {
      made.set(key, { id: existing.id, label: existing.label })
      continue
    }
    // A skill HR brings in by file is approved at once (spec 0013 AC-8).
    const tag = await tx.tag.create({ data: { kind, slug, label, active: true, ...(kind === 'skill' ? { approvedAt: new Date() } : {}) } })
    bySlug.set(slug, { id: tag.id, active: true, label })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'tag', entityId: tag.id, reason: 'job_import' })
    made.set(key, { id: tag.id, label })
  }
  return made
}

async function createEmployers(tx, viewer, wanted) {
  const made = new Map()
  const now = new Date()
  for (const [key, name] of wanted) {
    const e = await tx.employer.create({
      data: { name, maskedLabel: 'A company', approvalStatus: 'approved', approvedById: viewer.userId, approvedAt: now },
    })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'employer', entityId: e.id, reason: 'job_import' })
    made.set(key, { id: e.id, name: e.name })
  }
  return made
}

/** Insert one batch; → Set of the dedupe keys actually inserted. */
async function insertBatch(tx, jobs, { runId, createdById, now }) {
  const col = (f) => jobs.map(f)
  const rows = await tx.$queryRaw`
    INSERT INTO "opportunities" (
      "id", "slug", "employer_id", "title", "description", "engagement_type_tag_id", "city_tag_id", "pin_code", "work_mode",
      "pay_min_paise", "pay_max_paise", "pay_unit", "openings", "start_date", "duration_value", "duration_unit",
      "apply_by", "experience_min_years", "masked", "status", "created_by_id", "import_run_id", "updated_at"
    )
    SELECT t.id, t.slug, t.employer_id, t.title, t.description, t.engagement_type_tag_id, t.city_tag_id, t.pin_code,
           t.work_mode::"work_mode", t.pay_min, t.pay_max, t.pay_unit::"pay_unit", coalesce(t.openings, 1)::smallint,
           t.start_date, t.duration_value::smallint, t.duration_unit::"duration_unit", t.apply_by,
           t.experience_min_years::smallint, t.masked, 'open'::"opportunity_status", ${createdById}::uuid,
           ${runId}::uuid, ${now}::timestamptz
    FROM unnest(
      ${col((j) => j.id)}::uuid[], ${col((j) => j.slug)}::text[], ${col((j) => j.employerId)}::uuid[],
      ${col((j) => j.data.title)}::text[], ${col((j) => j.data.description)}::text[],
      ${col((j) => j.engagementTypeTagId)}::uuid[], ${col((j) => j.cityTagId)}::uuid[], ${col((j) => j.data.pinCode ?? null)}::text[],
      ${col((j) => j.data.workMode)}::text[], ${col((j) => j.data.payMinPaise)}::int[], ${col((j) => j.data.payMaxPaise)}::int[],
      ${col((j) => j.data.payUnit)}::text[], ${col((j) => j.data.openings)}::int[], ${col((j) => j.data.startDate)}::date[],
      ${col((j) => j.data.durationValue)}::int[], ${col((j) => j.data.durationUnit)}::text[], ${col((j) => j.data.applyBy)}::date[],
      ${col((j) => j.data.experienceMinYears)}::int[], ${col((j) => j.data.masked)}::boolean[]
    ) AS t(id, slug, employer_id, title, description, engagement_type_tag_id, city_tag_id, pin_code, work_mode, pay_min, pay_max,
           pay_unit, openings, start_date, duration_value, duration_unit, apply_by, experience_min_years, masked)
    ON CONFLICT DO NOTHING
    RETURNING "id"`
  return new Set(rows.map((r) => r.id))
}

/**
 * Import a CSV body. `fileName` is the name the person picked (.csv or .xlsx; an .xlsx was turned into
 * CSV in their browser). → { runId, rowCount, imported, failed, top, warnings }
 * Throws ImportFileError for a file refused as a whole (nothing written), 429 import_busy, 403 forbidden.
 */
export async function importJobs(prisma, viewer, { buffer, fileName }, { today = indiaToday() } = {}) {
  if (!canManageJobs(viewer)) throw forbidden()
  const upload = cleanUploadName(fileName)
  if (!upload) throw new ImportFileError('file_type')
  const sheet = readSheet(decodeCsv(buffer))
  void today

  return inTransaction(prisma, async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '60s'`
    await takeImportLock(tx)
    const lookups = await loadLookups(tx, sheet.rows)
    const { valid, failures, newEmployers, newSkills } = validateRows(sheet.rows, lookups)

    const employersMade = await createEmployers(tx, viewer, newEmployers)
    const skillsMade = await createTags(tx, viewer, 'skill', newSkills, lookups.bySlug.skill)
    const employerById = new Map([...lookups.employers.values()].map((e) => [e.id, e]))
    const cityLabelById = new Map()
    for (const e of lookups.cities.values()) cityLabelById.set(e.id, e.label)

    const jobs = valid.map((v) => {
      const employer = v.employer.id ? employerById.get(v.employer.id) : employersMade.get(v.employer.newKey)
      const city = v.city?.id ? { id: v.city.id, label: cityLabelById.get(v.city.id) } : null
      const skillIds = [...new Set(v.skills.map((s) => (s.id ? s.id : skillsMade.get(s.newKey).id)))]
      return {
        ...v,
        id: uuidv7(),
        employerId: employer.id,
        cityTagId: city?.id ?? null,
        skillIds,
        slug: opportunitySlug(v.data.title, city?.label),
        dbKey: dbDedupeKey(employer.name, v.data.title, city?.id ?? null),
      }
    })

    // Live jobs with the same key fail as duplicates before anything is inserted.
    const existing = jobs.length
      ? await tx.$queryRaw`SELECT "ref", "dedupe_key" FROM "opportunities"
          WHERE "dedupe_key" = ANY(${jobs.map((j) => j.dbKey)}::text[]) AND "status" NOT IN ('closed', 'rejected')`
      : []
    const refByKey = new Map(existing.map((r) => [r.dedupe_key, Number(r.ref)]))
    const toInsert = []
    for (const j of jobs) {
      if (refByKey.has(j.dbKey)) failures.push({ row: j.rowNumber, reason: `Duplicate of job #${refByKey.get(j.dbKey)}` })
      else toInsert.push(j)
    }

    const runId = uuidv7()
    const now = new Date()
    let imported = 0
    const lost = []
    for (let i = 0; i < toInsert.length; i += BATCH) {
      const batch = toInsert.slice(i, i + BATCH)
      const inserted = await insertBatch(tx, batch, { runId, createdById: viewer.userId, now })
      imported += inserted.size
      const tagRows = []
      for (const j of batch) {
        if (inserted.has(j.id)) for (const tagId of j.skillIds) tagRows.push({ opportunityId: j.id, tagId })
        else lost.push(j)
      }
      if (tagRows.length) await tx.opportunityTag.createMany({ data: tagRows })
    }
    if (lost.length) {
      const refs = await tx.$queryRaw`SELECT "ref", "dedupe_key" FROM "opportunities"
        WHERE "dedupe_key" = ANY(${lost.map((j) => j.dbKey)}::text[]) AND "status" NOT IN ('closed', 'rejected')`
      const lostRef = new Map(refs.map((r) => [r.dedupe_key, Number(r.ref)]))
      for (const j of lost) {
        const ref = lostRef.get(j.dbKey)
        failures.push({ row: j.rowNumber, reason: ref ? `Duplicate of job #${ref}` : 'Duplicate of another job in this file' })
      }
    }

    failures.sort((a, b) => a.row - b.row)
    await tx.jobImportRun.create({
      data: {
        id: runId,
        createdById: viewer.userId,
        fileName: upload.name,
        fileKind: upload.kind,
        rowCount: sheet.rows.length,
        importedCount: imported,
        failedCount: failures.length,
        errors: failures,
        warnings: sheet.warnings,
      },
    })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'job_import_run', entityId: runId })
    return {
      runId,
      rowCount: sheet.rows.length,
      imported,
      failed: failures.length,
      top: topFailures(failures),
      warnings: sheet.warnings,
    }
  })
}

const runOut = (r, { full = false } = {}) => ({
  id: r.id,
  fileName: r.fileName,
  fileKind: r.fileKind,
  rowCount: r.rowCount,
  imported: r.importedCount,
  failed: r.failedCount,
  createdAt: r.createdAt.toISOString(),
  createdBy: r.createdBy ? { name: r.createdBy.name, email: r.createdBy.email } : null,
  ...(full ? { errors: r.errors, warnings: r.warnings } : {}),
})

/** Past imports, newest first. */
export async function listImports(prisma, viewer, { cursor, limit } = {}) {
  if (!canManageJobs(viewer)) throw forbidden()
  const args = pageArgs({ cursor, limit })
  const rows = await prisma.jobImportRun.findMany({ ...args, include: { createdBy: { select: { name: true, email: true } } } })
  return pageResult(rows, rows.map((r) => runOut(r)), args.take)
}

/** One import with every failed row (AC-9). */
export async function getImport(prisma, viewer, id) {
  if (!canManageJobs(viewer)) throw forbidden()
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw notFound()
  const r = await prisma.jobImportRun.findUnique({ where: { id: String(id) }, include: { createdBy: { select: { name: true, email: true } } } })
  if (!r) throw notFound()
  return runOut(r, { full: true })
}

/** The failed rows as a CSV file, made safe for Excel (AC-9). → { fileName, body } */
export async function importErrorsCsv(prisma, viewer, id) {
  const run = await getImport(prisma, viewer, id)
  const base = run.fileName.replace(/\.(csv|xlsx)$/i, '')
  return {
    fileName: `${base}-errors.csv`,
    body: toCsv(['row', 'reason'], (run.errors ?? []).map((e) => [e.row, e.reason])),
  }
}
