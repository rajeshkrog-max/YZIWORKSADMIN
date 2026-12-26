// Opportunities (spec 0006, AC-12, AC-16, calls 3 and 4). An employer member of an approved employer
// creates one `submitted`; an admin creates one `draft`. Status moves go through status.js only.
// The ref comes from the database sequence (from 1001, never reused); the slug follows the title and
// city, while the ref never changes. What the public sees is spec 0007's rule (jobVisibility.js); guests
// read jobs through publicJobs.js and HR manages them through jobs.js.
import { checkCreate } from '../../netlify/lib/marketplace/transitions.js'
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { opportunitySlug } from '../../netlify/lib/marketplace/slug.js'
import { isAdminViewer, projectOpportunity } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { forbidden, invalid, notFound, unprocessable } from './errors.js'
import { OPPORTUNITY_INCLUDE } from './includes.js'
import { allowed, dateColumn, inTransaction, pageArgs, pageResult, requireVersion, scalarsOf, textOrNull } from './shared.js'
import { assertTag, assertTags } from './tags.js'
import { validatePinWithCity } from './locations.js'
import { updateVersioned } from './versioned.js'

const MEMBER_FIELDS = [
  'title', 'description', 'responsibilities', 'qualifications', 'experienceMinYears', 'engagementTypeTagId', 'cityTagId', 'pinCode',
  'workMode', 'payMinPaise', 'payMaxPaise', 'payUnit', 'payDisclosed', 'openings', 'startDate', 'durationValue',
  'durationUnit', 'applyBy', 'workHours', 'perks', 'jdFileId',
]
const ADMIN_FIELDS = [...MEMBER_FIELDS, 'maskedLabelOverride', 'ownerAdminId']
const TEXT = ['title', 'description', 'responsibilities', 'qualifications', 'workHours', 'perks', 'maskedLabelOverride']
const INTS = ['experienceMinYears', 'payMinPaise', 'payMaxPaise', 'openings', 'durationValue']
const WORK_MODES = ['on_site', 'remote', 'hybrid', 'any']
const PAY_UNITS = ['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift']
const DURATION_UNITS = ['day', 'week', 'month', 'year']

function cleanFields(input, keys) {
  const data = allowed(input, keys)
  for (const k of TEXT) if (k in data) data[k] = textOrNull(data[k])
  for (const k of ['title', 'description']) if (k in data && !data[k]) throw invalid(k)
  // Money is integer paise (spec 0005 rule 3): a float is refused, never rounded.
  for (const k of INTS) if (k in data && data[k] !== null && !Number.isInteger(data[k])) throw invalid(k)
  if ('workMode' in data && !WORK_MODES.includes(data.workMode)) throw invalid('work_mode')
  if ('payUnit' in data && data.payUnit !== null && !PAY_UNITS.includes(data.payUnit)) throw invalid('pay_unit')
  if ('durationUnit' in data && data.durationUnit !== null && !DURATION_UNITS.includes(data.durationUnit)) throw invalid('duration_unit')
  if ('payDisclosed' in data && typeof data.payDisclosed !== 'boolean') throw invalid('pay_disclosed')
  if ('startDate' in data) data.startDate = dateColumn(data.startDate, 'start_date')
  if ('applyBy' in data) data.applyBy = dateColumn(data.applyBy, 'apply_by')
  return data
}

/** The skill and extra city links, checked; undefined when the input does not touch them. */
async function linkTags(tx, input) {
  if (input?.skillTagIds === undefined && input?.extraCityTagIds === undefined) return undefined
  const skills = await assertTags(tx, input.skillTagIds ?? [], 'skill', 'skill_tag_ids')
  const cities = await assertTags(tx, input.extraCityTagIds ?? [], 'city', 'extra_city_tag_ids')
  return [...skills, ...cities].map((t) => t.id)
}

export async function createOpportunity(prisma, viewer, input) {
  if (!viewer?.userId) throw forbidden()
  const admin = isAdminViewer(viewer)
  const data = cleanFields(input, admin ? ADMIN_FIELDS : MEMBER_FIELDS)
  if (!data.title) throw invalid('title')
  if (!data.description) throw invalid('description')
  if (!data.workMode) throw invalid('work_mode')

  return inTransaction(prisma, async (tx) => {
    const employer = await tx.employer.findUnique({ where: { id: String(input?.employerId ?? '') }, select: { id: true, approvalStatus: true } })
    if (!employer || (!admin && !viewer.employerIds?.includes(employer.id))) throw notFound()
    const status = admin ? 'draft' : 'submitted'
    const check = checkCreate('opportunity', status, admin ? 'admin' : 'employer', { employerApproval: employer.approvalStatus })
    if (!check.ok) throw unprocessable(check.error)

    if (!data.engagementTypeTagId) throw invalid('engagement_type_tag_id')
    await assertTag(tx, data.engagementTypeTagId, 'engagement_type', 'engagement_type_tag_id')
    const city = await assertTag(tx, data.cityTagId, 'city', 'city_tag_id')
    if ('pinCode' in data) data.pinCode = await validatePinWithCity(tx, { pinCode: data.pinCode, cityTag: city })
    const tagIds = (await linkTags(tx, input)) ?? []

    const created = await tx.opportunity.create({
      data: { ...data, employerId: employer.id, status, slug: opportunitySlug(data.title, city?.label), createdById: viewer.userId },
    })
    if (tagIds.length) await tx.opportunityTag.createMany({ data: tagIds.map((tagId) => ({ opportunityId: created.id, tagId })) })
    await logCreate(tx, { actor: actorOf(viewer), entityType: 'opportunity', entityId: created.id })
    return tx.opportunity.findUnique({ where: { id: created.id }, include: OPPORTUNITY_INCLUDE })
  })
}

/**
 * Admins edit in any status. An employer member edits its own opportunity only while it is
 * `submitted` (after that YZI owns what the public sees). The ref never changes; the slug follows.
 */
export async function updateOpportunity(prisma, viewer, { id, version, data: input }, { today = indiaToday() } = {}) {
  const v = requireVersion(version)
  const admin = isAdminViewer(viewer)
  return inTransaction(prisma, async (tx) => {
    const row = await tx.opportunity.findUnique({ where: { id: String(id) }, include: OPPORTUNITY_INCLUDE })
    if (!row || !projectOpportunity(row, viewer, { today })) throw notFound()
    if (!admin && !(viewer?.approvedEmployerIds?.includes(row.employerId) && row.status === 'submitted')) throw forbidden()

    const data = cleanFields(input, admin ? ADMIN_FIELDS : MEMBER_FIELDS)
    if ('engagementTypeTagId' in data) await assertTag(tx, data.engagementTypeTagId, 'engagement_type', 'engagement_type_tag_id')
    const city = 'cityTagId' in data ? await assertTag(tx, data.cityTagId, 'city', 'city_tag_id') : row.cityTag
    if ('pinCode' in data) {
      data.pinCode = await validatePinWithCity(tx, { pinCode: data.pinCode, cityTag: city })
    } else if ('cityTagId' in data && row.pinCode) {
      await validatePinWithCity(tx, { pinCode: row.pinCode, cityTag: city })
    }
    if ('title' in data || 'cityTagId' in data) data.slug = opportunitySlug(data.title ?? row.title, city?.label)
    const tagIds = await linkTags(tx, input)

    const after = await updateVersioned(tx, 'opportunity', { id: row.id, version: v, data })
    const before = scalarsOf(row)
    if (tagIds !== undefined) {
      const oldIds = row.tags.map((t) => t.tagId).sort()
      await tx.opportunityTag.deleteMany({ where: { opportunityId: row.id } })
      if (tagIds.length) await tx.opportunityTag.createMany({ data: tagIds.map((tagId) => ({ opportunityId: row.id, tagId })) })
      before.tagIds = oldIds
      after.tagIds = [...tagIds].sort()
    }
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'opportunity', entityId: row.id, before, after })
    return tx.opportunity.findUnique({ where: { id: row.id }, include: OPPORTUNITY_INCLUDE })
  })
}

/**
 * The job behind /jobs/<ref>-<slug>, projected for a signed in viewer. 404 when not visible. Guests never
 * come here: they read the view public_jobs through publicJobs.js (spec 0007 AC-16).
 */
export async function getByRef(prisma, viewer, ref, { today = indiaToday() } = {}) {
  if (!viewer?.userId) throw notFound()
  const n = Number(ref)
  if (!Number.isInteger(n) || n < 1001 || n > 2_147_483_647) throw notFound()
  const row = await prisma.opportunity.findUnique({ where: { ref: n }, include: OPPORTUNITY_INCLUDE })
  const view = projectOpportunity(row, viewer, { today })
  if (!view) throw notFound()
  return view
}

export async function listForAdmin(prisma, viewer, { status, employerId, cursor, limit, today = indiaToday() } = {}) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const args = pageArgs({ cursor, limit })
  const rows = await prisma.opportunity.findMany({
    where: { ...(status ? { status } : {}), ...(employerId ? { employerId: String(employerId) } : {}) },
    include: OPPORTUNITY_INCLUDE,
    ...args,
  })
  return pageResult(rows, rows.map((r) => projectOpportunity(r, viewer, { today })), args.take)
}

/** An approved employer's own opportunities in any status. */
export async function listForEmployer(prisma, viewer, { employerId, status, cursor, limit, today = indiaToday() } = {}) {
  if (!viewer?.approvedEmployerIds?.includes(String(employerId))) throw notFound()
  const args = pageArgs({ cursor, limit })
  const rows = await prisma.opportunity.findMany({
    where: { employerId: String(employerId), ...(status ? { status } : {}) },
    include: OPPORTUNITY_INCLUDE,
    ...args,
  })
  return pageResult(rows, rows.map((r) => projectOpportunity(r, viewer, { today })), args.take)
}
