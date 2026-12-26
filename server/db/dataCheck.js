// The owner report (spec 0020, AC-14): reads stored records in batches and lists the values that break a
// field rule. Read only, admins and owners only, shape rules only (no DNS lookups). Changes nothing.
import { isAdminViewer } from '../../netlify/lib/marketplace/projections.js'
import { createCollector } from '../../netlify/lib/fields/dataCheck.js'
import { forbidden } from './errors.js'

const BATCH = 1000

/** Every row of `model` matching `where`, read `BATCH` at a time by id, handed to `each`. */
async function eachRow(model, { where = {}, select }, each) {
  let cursor = null
  for (;;) {
    const rows = await model.findMany({ where, select: { ...select, id: true }, orderBy: { id: 'asc' }, take: BATCH, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}) })
    for (const row of rows) each(row)
    if (rows.length < BATCH) return
    cursor = rows[rows.length - 1].id
  }
}

export async function dataCheck(prisma, viewer, { today = null } = {}) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const found = createCollector({ today })
  await eachRow(prisma.user, { where: { erasedAt: null }, select: { name: true, email: true, phone: true, birthDate: true } }, (r) => found.add('user', r))
  await eachRow(prisma.candidateProfile, { where: { user: { erasedAt: null } }, select: { headline: true, about: true, linkedinUrl: true, portfolioUrl: true } }, (r) => found.add('profile', r))
  await eachRow(prisma.tag, { where: { kind: { in: ['skill', 'city'] }, active: true }, select: { kind: true, label: true } }, (r) => found.add(r.kind, r))
  await eachRow(
    prisma.opportunity,
    {
      select: { ref: true, status: true, title: true, description: true, responsibilities: true, qualifications: true, workHours: true, perks: true, payMinPaise: true, payMaxPaise: true, openings: true, experienceMinYears: true, durationValue: true },
    },
    (r) => found.add(r.status === 'submitted' ? 'requirement' : 'job', r),
  )
  await eachRow(prisma.employer, { select: { name: true, contactName: true, contactPhone: true, website: true } }, (r) => found.add('employer', r))
  return found.result()
}
