// HR job management (spec 0007, YW-2: AC-10, AC-11, AC-21; calls 3, 4, 15, 16). HR, admins and owners only.
//
// Jobs made here start `open` and hidden (visible = false): hiding is the switch's job, not `draft`.
// company_name is never written by code: the trigger copies the employer's name. A company name typed
// by HR finds its employer by normalised name, or creates it `approved` (HR adds YZI's own clients).
//
// Switch rules (call 3): Visible on needs a public status (`not_publishable`); Active on for a `filled`
// job moves it back to `open`, for `paused` or `closed` it is refused (`invalid_transition`).
// A change that would duplicate a live job (same company, title and city) answers 409 duplicate with
// that job's ref (the partial unique index opportunities_dedupe_key_live decides).
import { checkCreate } from '../../netlify/lib/marketplace/transitions.js'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { isPublishable } from '../../netlify/lib/marketplace/jobVisibility.js'
import { dbDedupeKey } from '../../netlify/lib/marketplace/jobImport.js'
import { cleanBlock, cleanLine, nameKey } from '../../netlify/lib/marketplace/names.js'
import { opportunitySlug } from '../../netlify/lib/marketplace/slug.js'
import { canManageJobs, projectOpportunity, projectProfile } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate, logView } from './activity.js'
import { MarketplaceError, forbidden, invalid, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { OPPORTUNITY_INCLUDE } from './includes.js'
import { dateColumn, inTransaction, pageArgs, pageResult, requireVersion, scalarsOf } from './shared.js'
import { assertTag, assertTags, newTagNames, tagsFromNames } from './tags.js'
import { validatePinWithCity } from './locations.js'

const RELOAD_FOR_CITY = () => new MarketplaceError(422, { error: 'invalid', field: 'new_cities', message: 'Please reload the page and try again.' })
const PIN_REQUIRED = () => new MarketplaceError(422, { error: 'pin_required', field: 'pin_code', message: 'Add a 6 digit PIN code before making an on site or hybrid job visible.' })
import { updateVersioned } from './versioned.js'
import { employerForm, jobForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const isoDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null)
/** The stored job values the field rules compare against (spec 0020, AC-12). */
const jobBefore = (row) => ({
  title: row.title,
  companyName: row.companyName,
  description: row.description,
  responsibilities: row.responsibilities,
  qualifications: row.qualifications,
  workHours: row.workHours,
  perks: row.perks,
  workMode: row.workMode,
  pinCode: row.pinCode,
  payMinPaise: row.payMinPaise,
  payMaxPaise: row.payMaxPaise,
  payUnit: row.payUnit,
  openings: row.openings,
  experienceMinYears: row.experienceMinYears,
  durationValue: row.durationValue,
  durationUnit: row.durationUnit,
  startDate: isoDay(row.startDate),
  applyBy: isoDay(row.applyBy),
})

const LINE_LIMITS = { title: 120, workHours: 500, perks: 500 }
const BLOCK_LIMITS = { description: 10000, responsibilities: 5000, qualifications: 5000 }
const WORK_MODES = ['on_site', 'remote', 'hybrid', 'any']
const PAY_UNITS = ['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift']
const DURATION_UNITS = ['day', 'week', 'month', 'year']
const INTS = { experienceMinYears: [0, 60], payMinPaise: [0, 2_147_483_647], payMaxPaise: [0, 2_147_483_647], openings: [1, 32767], durationValue: [1, 32767] }
const FLAGS = ['active', 'visible', 'masked']

const has = (o, k) => o != null && Object.hasOwn(o, k) && o[k] !== undefined

function requireHr(viewer) {
  if (!canManageJobs(viewer)) throw forbidden()
}

/** The writable job fields from input, cleaned and checked (tags and company are handled separately). */
function cleanJobFields(input) {
  const data = {}
  for (const [k, max] of Object.entries(LINE_LIMITS)) {
    if (!has(input, k)) continue
    const v = cleanLine(input[k])
    if (k === 'title' && !v) throw invalid('title')
    if (v.length > max) throw invalid(k)
    data[k] = v || null
  }
  for (const [k, max] of Object.entries(BLOCK_LIMITS)) {
    if (!has(input, k)) continue
    const v = cleanBlock(input[k])
    if (k === 'description' && !v) throw invalid('description')
    if (v.length > max) throw invalid(k)
    data[k] = v || null
  }
  for (const [k, [min, max]] of Object.entries(INTS)) {
    if (!has(input, k)) continue
    const v = input[k]
    if (v === null || v === '') data[k] = k === 'openings' ? 1 : null
    else if (!Number.isInteger(v) || v < min || v > max) throw invalid(k)
    else data[k] = v
  }
  if (has(input, 'workMode')) {
    if (!WORK_MODES.includes(input.workMode)) throw invalid('work_mode')
    data.workMode = input.workMode
  }
  if (has(input, 'payUnit')) {
    if (input.payUnit !== null && !PAY_UNITS.includes(input.payUnit)) throw invalid('pay_unit')
    data.payUnit = input.payUnit
  }
  if (has(input, 'durationUnit')) {
    if (input.durationUnit !== null && !DURATION_UNITS.includes(input.durationUnit)) throw invalid('duration_unit')
    data.durationUnit = input.durationUnit
  }
  if (has(input, 'payDisclosed')) {
    if (typeof input.payDisclosed !== 'boolean') throw invalid('pay_disclosed')
    data.payDisclosed = input.payDisclosed
  }
  if (has(input, 'startDate')) data.startDate = dateColumn(input.startDate, 'start_date')
  if (has(input, 'applyBy')) data.applyBy = dateColumn(input.applyBy, 'apply_by')
  for (const f of FLAGS) {
    if (!has(input, f)) continue
    if (typeof input[f] !== 'boolean') throw invalid(f)
    data[f] = input[f]
  }
  return data
}

/**
 * The approved employer with this name (normalised), created `approved` if there is none (call 16).
 * A found employer that is not approved answers 422 employer_not_approved. Runs in the caller's transaction.
 */
export async function findOrCreateEmployer(tx, viewer, name, contact = {}) {
  const display = cleanLine(name)
  if (!display || display.length > 120) throw invalid('company_name')
  const key = nameKey(display)
  const rows = await tx.$queryRaw`
    SELECT "id", "name", "approval_status"::text AS "approval_status" FROM "employers"
    WHERE lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g')) = ${key} LIMIT 1`
  if (rows[0]) {
    if (rows[0].approval_status !== 'approved') throw unprocessable('employer_not_approved')
    return { id: rows[0].id, name: rows[0].name, created: false }
  }
  const now = new Date()
  const employer = await tx.employer.create({
    data: { name: display, maskedLabel: 'A company', approvalStatus: 'approved', approvedById: viewer.userId, approvedAt: now, ...contact },
  })
  await logCreate(tx, { actor: actorOf(viewer), entityType: 'employer', entityId: employer.id })
  return { id: employer.id, name: employer.name, created: true }
}

/** The ref of a live job with this duplicate key, other than `exceptId`, or null. */
async function liveDuplicateRef(prisma, key, exceptId = null) {
  const rows = await prisma.$queryRaw`
    SELECT "ref" FROM "opportunities"
    WHERE "dedupe_key" = ${key} AND "status" NOT IN ('closed', 'rejected')
      AND (${exceptId}::uuid IS NULL OR "id" <> ${exceptId}::uuid)
    LIMIT 1`
  return rows[0] ? Number(rows[0].ref) : null
}

const duplicate = (ref) => new MarketplaceError(409, { error: 'duplicate', ref })

/** Run `work` once more after a unique violation that is not a duplicate job (two new employers at once). */
async function withDuplicateCheck(prisma, keyOf, work) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work()
    } catch (err) {
      if (!isUniqueViolation(err)) throw err
      const key = keyOf()
      const ref = key ? await liveDuplicateRef(prisma, key.key, key.exceptId) : null
      if (ref) throw duplicate(ref)
      if (attempt >= 1) throw err
    }
  }
}


const CONTACT_LIMITS = { contactName: 120, contactPhone: 20, website: 200 }

/** Optional contact fields for a new employer (spec 0009 AC-6), cleaned. */
function cleanContact(e) {
  const out = {}
  for (const [k, max] of Object.entries(CONTACT_LIMITS)) {
    const v = cleanLine(e?.[k] ?? '')
    if (!v) continue
    if (v.length > max) throw invalid(k === 'contactName' ? 'contact_name' : k === 'contactPhone' ? 'contact_phone' : 'website')
    if (k === 'contactPhone' && !/^[+\d][\d\s-]{5,19}$/.test(v)) throw invalid('contact_phone')
    if (k === 'website' && !/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(v)) throw invalid('website')
    out[k] = v
  }
  return out
}

/** The employer for a new job: a chosen id, a new or same-name employer, or the spec 0007 company name. */
async function employerFor(tx, viewer, input) {
  if (input?.employerId) {
    const e = await tx.employer.findUnique({ where: { id: String(input.employerId) }, select: { id: true, name: true, approvalStatus: true } })
    if (!e) throw invalid('employer_id')
    if (e.approvalStatus !== 'approved') throw unprocessable('employer_not_approved')
    return { id: e.id, name: e.name, created: false }
  }
  if (input?.employer && typeof input.employer === 'object') return findOrCreateEmployer(tx, viewer, input.employer.name, cleanContact(input.employer))
  return findOrCreateEmployer(tx, viewer, input?.companyName)
}

/**
 * HR creates one job: `open`, hidden unless `visible` is sent true; or, from intake (spec 0009), a `draft`
 * linked to its JD file, with an employer chosen or added and new city and skill tags. → the HR projection.
 */
export async function createJob(prisma, viewer, input, { today = indiaToday() } = {}) {
  requireHr(viewer)
  if (input?.status !== undefined && input.status !== 'draft') throw invalid('status')
  const isDraft = input?.status === 'draft'
  if (isDraft && input?.visible === true) throw invalid('visible')
  // Spec 0020 (AC-1, AC-6, AC-9 to AC-11): the shared field rules; a new job has no stored row.
  marketplaceFields(jobForm, input, { today })
  if (input?.employer && typeof input.employer === 'object') {
    const checked = marketplaceFields(employerForm, input.employer)
    if (checked.website) input = { ...input, employer: { ...input.employer, website: checked.website } }
  }
  // Spec 0011 AC-3: typed cities are no longer accepted; an old page left open gets a reload message.
  if (Array.isArray(input?.newCities) && input.newCities.length > 0) throw RELOAD_FOR_CITY()
  const { newSkills } = newTagNames({ newSkills: input?.newSkills })
  const data = cleanJobFields(input)
  if (!data.title) throw invalid('title')
  if (!data.description) throw invalid('description')
  if (!data.workMode) throw invalid('work_mode')
  let keyInfo = null
  let employerReused = null

  const created = await withDuplicateCheck(
    prisma,
    () => keyInfo,
    () =>
      inTransaction(prisma, async (tx) => {
        const employer = await employerFor(tx, viewer, input)
        // Spec 0009 AC-6: HR typed a "new" employer that is already on file, so say so.
        employerReused = !input?.employerId && input?.employer && !employer.created ? employer.name : null
        const check = checkCreate('opportunity', isDraft ? 'draft' : 'open', 'admin', { employerApproval: 'approved' })
        if (!check.ok) throw unprocessable(check.error)
        if (!input?.engagementTypeTagId) throw invalid('engagement_type_tag_id')
        await assertTag(tx, input.engagementTypeTagId, 'engagement_type', 'engagement_type_tag_id')
        const city = await assertTag(tx, input?.cityTagId, 'city', 'city_tag_id')
        if (!city && data.workMode !== 'remote') throw invalid('city_tag_id')
        const pinCode = has(input, 'pinCode') ? await validatePinWithCity(tx, { pinCode: input.pinCode, cityTag: city }) : null
        // Spec 0011 AC-5: a non-remote job cannot start Visible without a PIN code.
        if (data.visible && data.workMode !== 'remote' && !pinCode) throw PIN_REQUIRED()
        const skills = [...(await assertTags(tx, input?.skillTagIds ?? [], 'skill', 'skill_tag_ids')), ...(await tagsFromNames(tx, viewer, 'skill', newSkills))]
        let jdFileId = null
        if (input?.jdFileId) {
          const jd = await tx.file.findUnique({ where: { id: String(input.jdFileId) }, select: { id: true, kind: true, deletedAt: true } })
          if (!jd || jd.kind !== 'jd' || jd.deletedAt) throw invalid('jd_file_id')
          jdFileId = jd.id
        }
        keyInfo = { key: dbDedupeKey(employer.name, data.title, city?.id ?? null), exceptId: null }

        const now = new Date()
        const row = await tx.opportunity.create({
          data: {
            ...data,
            employerId: employer.id,
            engagementTypeTagId: input.engagementTypeTagId,
            cityTagId: city?.id ?? null,
            pinCode,
            status: isDraft ? 'draft' : 'open',
            jdFileId,
            slug: opportunitySlug(data.title, city?.label),
            createdById: viewer.userId,
            ...(data.visible ? { publishedAt: now } : {}),
          },
        })
        const uniqueSkills = [...new Map(skills.map((t) => [t.id, t])).values()]
        if (uniqueSkills.length) await tx.opportunityTag.createMany({ data: uniqueSkills.map((t) => ({ opportunityId: row.id, tagId: t.id })) })
        await logCreate(tx, { actor: actorOf(viewer), entityType: 'opportunity', entityId: row.id })
        return tx.opportunity.findUnique({ where: { id: row.id }, include: OPPORTUNITY_INCLUDE })
      }),
  )
  const job = projectOpportunity(created, viewer, { today })
  return employerReused ? { ...job, employerReused } : job
}

async function loadByRef(db, ref) {
  const n = Number(ref)
  if (!Number.isInteger(n) || n < 1001 || n > 2_147_483_647) throw notFound()
  const row = await db.opportunity.findUnique({ where: { ref: n }, include: OPPORTUNITY_INCLUDE })
  if (!row) throw notFound()
  return row
}

/** HR reads one job by ref (any status, any switch). */
export async function getJobForHr(prisma, viewer, ref, { today = indiaToday() } = {}) {
  requireHr(viewer)
  return projectOpportunity(await loadByRef(prisma, ref), viewer, { today })
}

/**
 * HR edits a job and its switches (AC-10, AC-11). `version` is the one the editor read. → the HR
 * projection with the new version.
 */
export async function updateJob(prisma, viewer, { ref, version, data: input }, { today = indiaToday() } = {}) {
  requireHr(viewer)
  const v = requireVersion(version)
  const data = cleanJobFields(input)
  // Spec 0011 AC-3: typed cities are no longer accepted.
  if (Array.isArray(input?.newCities) && input.newCities.length > 0) throw RELOAD_FOR_CITY()
  const { newSkills } = newTagNames({ newSkills: input?.newSkills })
  let keyInfo = null

  const updated = await withDuplicateCheck(
    prisma,
    () => keyInfo,
    () =>
      inTransaction(prisma, async (tx) => {
        const row = await loadByRef(tx, ref)
        if (row.version !== v) throw new MarketplaceError(409, { error: 'stale_version' })
        // Spec 0020 (AC-12): stored values sent back unchanged still pass.
        marketplaceFields(jobForm, input, { before: jobBefore(row), today })
        const change = { ...data }

        let employerName = row.companyName
        if (has(input, 'companyName') && nameKey(input.companyName) !== nameKey(row.companyName)) {
          const employer = await findOrCreateEmployer(tx, viewer, input.companyName)
          change.employerId = employer.id
          employerName = employer.name
        }
        if (has(input, 'engagementTypeTagId')) {
          await assertTag(tx, input.engagementTypeTagId, 'engagement_type', 'engagement_type_tag_id')
          change.engagementTypeTagId = input.engagementTypeTagId
        }
        let city = row.cityTag
        const cityChanged = has(input, 'cityTagId')
        if (has(input, 'cityTagId')) {
          city = await assertTag(tx, input.cityTagId, 'city', 'city_tag_id')
          change.cityTagId = city?.id ?? null
        }
        const workMode = change.workMode ?? row.workMode
        if (!city && workMode !== 'remote') throw invalid('city_tag_id')
        if (has(input, 'pinCode')) {
          change.pinCode = await validatePinWithCity(tx, { pinCode: input.pinCode, cityTag: city })
        } else if (cityChanged && row.pinCode) {
          await validatePinWithCity(tx, { pinCode: row.pinCode, cityTag: city })
        }
        // Spec 0011 AC-5: a non-remote job cannot switch Visible on or be saved while Visible without a PIN.
        const nextVisible = has(change, 'visible') ? change.visible : row.visible
        const nextPin = has(change, 'pinCode') ? change.pinCode : row.pinCode
        if (nextVisible && workMode !== 'remote' && !nextPin) throw PIN_REQUIRED()
        let skills = has(input, 'skillTagIds') ? await assertTags(tx, input.skillTagIds ?? [], 'skill', 'skill_tag_ids') : null
        if (newSkills.length) {
          const kept = skills ?? row.tags.filter((t) => t.tag?.kind === 'skill').map((t) => t.tag)
          skills = [...new Map([...kept, ...(await tagsFromNames(tx, viewer, 'skill', newSkills, 'job_edit'))].map((t) => [t.id, t])).values()]
        }

        // Switch rules (call 3).
        const now = new Date()
        if (change.visible === true && !row.visible) {
          if (!isPublishable(row.status)) throw unprocessable('not_publishable')
          if (!row.publishedAt) change.publishedAt = now
        }
        if (change.active === true && !row.active) {
          if (row.status === 'filled') {
            const approval = await tx.$queryRaw`SELECT approval_status::text AS s FROM employers WHERE id = ${change.employerId ?? row.employerId}::uuid FOR SHARE`
            if (approval[0]?.s !== 'approved') throw unprocessable('invalid_transition')
            change.status = 'open'
            change.statusReason = null
            change.closedAt = null
          } else if (row.status !== 'open') {
            throw unprocessable('invalid_transition')
          }
        }
        const title = change.title ?? row.title
        if (has(change, 'title') || cityChanged) change.slug = opportunitySlug(title, city?.label)
        keyInfo = { key: dbDedupeKey(employerName, title, city?.id ?? null), exceptId: row.id }

        const before = scalarsOf(row)
        const after = await updateVersioned(tx, 'opportunity', { id: row.id, version: v, data: change })
        if (skills) {
          before.skillTagIds = row.tags.filter((t) => t.tag?.kind === 'skill').map((t) => t.tagId).sort()
          after.skillTagIds = skills.map((t) => t.id).sort()
          await tx.opportunityTag.deleteMany({ where: { opportunityId: row.id, tag: { kind: 'skill' } } })
          if (skills.length) await tx.opportunityTag.createMany({ data: skills.map((t) => ({ opportunityId: row.id, tagId: t.id })) })
        }
        await logChanges(tx, {
          actor: actorOf(viewer),
          entityType: 'opportunity',
          entityId: row.id,
          before,
          after,
          action: change.status ? 'status_changed' : 'updated',
          statusField: change.status ? 'status' : null,
        })
        return tx.opportunity.findUnique({ where: { id: row.id }, include: OPPORTUNITY_INCLUDE })
      }),
  )
  return projectOpportunity(updated, viewer, { today })
}

/**
 * HR's job list, newest first, with filters and the number of people who applied. `q` matches the title
 * or the company name. → { items, nextCursor }
 */
const JOB_STATUSES = ['submitted', 'rejected', 'draft', 'open', 'paused', 'filled', 'closed']

/**
 * HR's job list (spec 0007; spec 0009 AC-13, AC-14 add `status`, `staleDrafts`, `pastApplyBy`). With no
 * status every job but drafts shows.
 */
export async function listJobsForHr(prisma, viewer, { cursor, limit, q, visible, active, masked, status, staleDrafts, pastApplyBy, today = indiaToday() } = {}) {
  requireHr(viewer)
  const args = pageArgs({ cursor, limit })
  const where = {}
  if (status != null && status !== '') {
    if (!JOB_STATUSES.includes(status)) throw new MarketplaceError(400, { error: 'invalid', field: 'status' })
    where.status = status
  } else {
    // Drafts and business requirements waiting for HR have their own views (spec 0012 call 9).
    where.status = { notIn: ['draft', 'submitted'] }
  }
  if (staleDrafts === true || staleDrafts === '1') Object.assign(where, { status: 'draft', updatedAt: { lte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } })
  if (pastApplyBy === true || pastApplyBy === '1') Object.assign(where, { status: 'open', applyBy: { lt: new Date(`${today}T00:00:00Z`) } })
  const text = cleanLine(q).slice(0, 100)
  if (text) where.OR = [{ title: { contains: text, mode: 'insensitive' } }, { companyName: { contains: text, mode: 'insensitive' } }]
  for (const [k, v] of Object.entries({ visible, active, masked })) {
    if (v === true || v === 'true') where[k] = true
    else if (v === false || v === 'false') where[k] = false
  }
  const rows = await prisma.opportunity.findMany({
    where,
    include: { ...OPPORTUNITY_INCLUDE, _count: { select: { applications: { where: { candidateAppliedAt: { not: null } } } } } },
    ...args,
  })
  const items = rows.map((r) => ({ ...projectOpportunity(r, viewer, { today }), applicantCount: r._count.applications }))
  return pageResult(rows, items, args.take)
}

/**
 * The people who applied to a job (AC-21): name, email, phone, note, time and status, newest first. Each
 * application shown writes one `viewed` row in the same transaction; if that fails, nothing is shown.
 */
export async function listApplicantsForHr(prisma, viewer, { ref, cursor, limit } = {}) {
  requireHr(viewer)
  const take = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 50)
  return inTransaction(prisma, async (tx) => {
    const job = await loadByRef(tx, ref)
    const rows = await tx.application.findMany({
      where: { opportunityId: job.id, candidateAppliedAt: { not: null } },
      orderBy: [{ candidateAppliedAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor ? { cursor: { id: String(cursor) }, skip: 1 } : {}),
      include: {
        candidateProfile: {
          include: { user: { include: { consents: { where: { withdrawnAt: null } } } }, cityTag: true, tags: { include: { tag: true } } },
        },
      },
    })
    const actor = actorOf(viewer)
    // Spec 0008 AC-19: the list now also shows the profile (when the candidate's consent allows).
    for (const r of rows) await logView(tx, { actor, entityType: 'application', entityId: r.id, field: 'email,phone,profile' })
    return {
      items: rows.map((r) => {
        const user = r.candidateProfile?.user
        const erased = Boolean(user?.erasedAt) // an erased person's contact details are never shown again
        return {
          applicationId: r.id,
          name: erased ? '' : (user?.name ?? ''),
          email: erased ? null : (user?.email ?? null),
          phone: erased ? null : (user?.phone ?? null),
          note: erased ? null : (r.note ?? null),
          appliedAt: r.candidateAppliedAt.toISOString(),
          status: r.status,
          statusReason: r.statusReason ?? null,
          interviewAt: r.interviewAt ?? null,
          version: r.version,
          profile: erased ? null : projectProfile(r.candidateProfile, viewer, 'hr_applicant'),
        }
      }),
      nextCursor: rows.length === take ? rows[rows.length - 1].id : null,
    }
  })
}
