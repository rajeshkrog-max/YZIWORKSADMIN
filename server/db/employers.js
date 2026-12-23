// Employers and their members (spec 0006). Created `pending` (by the employer at sign up, or by an
// admin); approval moves go through status.js only. The masked label defaults to
// "A <city> <industry> company" and admins may edit it.
import { checkCreate } from '../../netlify/lib/marketplace/transitions.js'
import { defaultMaskedLabel } from '../../netlify/lib/marketplace/maskedLabel.js'
import { isAdminViewer, projectEmployer } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { conflict, forbidden, invalid, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { EMPLOYER_INCLUDE } from './includes.js'
import { allowed, inTransaction, pageArgs, pageResult, requireVersion, scalarsOf, textOrNull } from './shared.js'
import { assertTag } from './tags.js'
import { updateVersioned } from './versioned.js'
import { employerForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

// Spec 0020: the shared rules for business name, contact person, WhatsApp and website. Here the name's field code is 'name'.
const EMPLOYER_CODES = { name: 'name', contactName: 'contact_name', contactPhone: 'contact_phone', website: 'website' }
/** Check the sent fields (AC-12 against `before`); the website is stored cleaned ('acme.in' → 'https://acme.in'). */
function checkEmployerFields(input, before = null) {
  const value = marketplaceFields(employerForm, input, { before, codes: EMPLOYER_CODES })
  return value.website !== undefined ? { ...input, website: value.website } : input
}

const MEMBER_FIELDS = ['name', 'industryTagId', 'cityTagId', 'size', 'website', 'gstin', 'registeredAddress', 'contactName', 'contactPhone']
const ADMIN_FIELDS = [...MEMBER_FIELDS, 'showName', 'maskedLabel', 'ownerAdminId']
const SIZES = ['s1_10', 's11_50', 's51_200', 's201_1000', 's1000_plus']

/** Clean the editable fields; tags are checked separately (they need the transaction). */
function cleanFields(input, keys) {
  const data = allowed(input, keys)
  for (const k of ['name', 'website', 'registeredAddress', 'contactName', 'contactPhone', 'maskedLabel']) {
    if (k in data) data[k] = textOrNull(data[k])
  }
  if ('name' in data && !data.name) throw invalid('name')
  if ('maskedLabel' in data && !data.maskedLabel) throw invalid('masked_label')
  if ('gstin' in data) data.gstin = textOrNull(data.gstin)?.toUpperCase() ?? null
  if ('size' in data && data.size !== null && !SIZES.includes(data.size)) throw invalid('size')
  if ('showName' in data && typeof data.showName !== 'boolean') throw invalid('show_name')
  return data
}

const withConflict = async (work) => {
  try {
    return await work()
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

/** An admin, or a signed in user signing their business up (they become its owner member). */
export async function createEmployer(prisma, viewer, input) {
  if (!viewer?.userId) throw forbidden()
  const admin = isAdminViewer(viewer)
  const check = checkCreate('employer', 'pending', admin ? 'admin' : 'employer')
  if (!check.ok) throw unprocessable(check.error)
  const data = cleanFields(checkEmployerFields(input), admin ? ADMIN_FIELDS : MEMBER_FIELDS)
  if (!data.name) throw invalid('name')

  return withConflict(() =>
    inTransaction(prisma, async (tx) => {
      const industry = await assertTag(tx, data.industryTagId, 'industry', 'industry_tag_id')
      const city = await assertTag(tx, data.cityTagId, 'city', 'city_tag_id')
      const employer = await tx.employer.create({
        data: { ...data, maskedLabel: data.maskedLabel ?? defaultMaskedLabel(city?.label, industry?.label), approvalStatus: 'pending' },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'employer', entityId: employer.id })
      if (!admin) {
        const member = await tx.employerMember.create({ data: { employerId: employer.id, userId: viewer.userId, role: 'owner' } })
        await logCreate(tx, { actor: actorOf(viewer), entityType: 'employer_member', entityId: member.id })
      }
      return tx.employer.findUnique({ where: { id: employer.id }, include: EMPLOYER_INCLUDE })
    }),
  )
}

/** Admins edit every field; an owner member edits the business details, not the masking. */
export async function updateEmployer(prisma, viewer, { id, version, data: input }) {
  const v = requireVersion(version)
  const admin = isAdminViewer(viewer)
  return withConflict(() =>
    inTransaction(prisma, async (tx) => {
      const row = await tx.employer.findUnique({ where: { id: String(id) }, include: EMPLOYER_INCLUDE })
      if (!row || !projectEmployer(row, viewer)) throw notFound()
      if (!admin) {
        const membership = viewer?.userId
          ? await tx.employerMember.findUnique({ where: { employerId_userId: { employerId: row.id, userId: viewer.userId } } })
          : null
        if (membership?.role !== 'owner') throw forbidden()
      }
      const checked = checkEmployerFields(input, { name: row.name, contactName: row.contactName, contactPhone: row.contactPhone, website: row.website })
      const data = cleanFields(checked, admin ? ADMIN_FIELDS : MEMBER_FIELDS)
      const industry = 'industryTagId' in data ? await assertTag(tx, data.industryTagId, 'industry', 'industry_tag_id') : row.industryTag
      const city = 'cityTagId' in data ? await assertTag(tx, data.cityTagId, 'city', 'city_tag_id') : row.cityTag
      // Keep the default label in step with city and industry, unless an admin wrote their own.
      const oldDefault = defaultMaskedLabel(row.cityTag?.label, row.industryTag?.label)
      if (!('maskedLabel' in data) && row.maskedLabel === oldDefault) data.maskedLabel = defaultMaskedLabel(city?.label, industry?.label)

      const after = await updateVersioned(tx, 'employer', { id: row.id, version: v, data })
      await logChanges(tx, { actor: actorOf(viewer), entityType: 'employer', entityId: row.id, before: scalarsOf(row), after })
      return tx.employer.findUnique({ where: { id: row.id }, include: EMPLOYER_INCLUDE })
    }),
  )
}

/** An admin, or an owner member of that employer, adds a user. */
export async function addMember(prisma, viewer, { employerId, userId, role = 'member' }) {
  if (!['owner', 'member'].includes(role)) throw invalid('role')
  return withConflict(() =>
    inTransaction(prisma, async (tx) => {
      const employer = await tx.employer.findUnique({ where: { id: String(employerId) }, select: { id: true } })
      if (!employer) throw notFound()
      if (!isAdminViewer(viewer)) {
        const mine = viewer?.userId
          ? await tx.employerMember.findUnique({ where: { employerId_userId: { employerId: employer.id, userId: viewer.userId } } })
          : null
        if (!mine) throw notFound()
        if (mine.role !== 'owner') throw forbidden()
      }
      const user = await tx.user.findUnique({ where: { id: String(userId) }, select: { id: true, erasedAt: true } })
      if (!user || user.erasedAt) throw notFound()
      const member = await tx.employerMember.create({ data: { employerId: employer.id, userId: user.id, role } })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'employer_member', entityId: member.id })
      return member
    }),
  )
}

/** Admins: every employer (optionally by status). Others: the employers they belong to. */
export async function listEmployers(prisma, viewer, { status, cursor, limit } = {}) {
  const args = pageArgs({ cursor, limit })
  let where
  if (isAdminViewer(viewer)) where = status ? { approvalStatus: status } : {}
  else if (viewer?.employerIds?.length) where = { id: { in: [...viewer.employerIds] } }
  else return { items: [], nextCursor: null }
  const rows = await prisma.employer.findMany({ where, include: EMPLOYER_INCLUDE, ...args })
  return pageResult(rows, rows.map((r) => projectEmployer(r, viewer)), args.take)
}
