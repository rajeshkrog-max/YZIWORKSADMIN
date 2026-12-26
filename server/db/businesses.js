// A business signing itself up and the admin queue that approves it (spec 0012 calls 6 to 8).
// Uses employers.js for the writes and status.js for approval, so the rules and the log stay in one place.
import { isAdminViewer, projectEmployer } from '../../netlify/lib/marketplace/projections.js'
import { createEmployer } from './employers.js'
import { MarketplaceError, forbidden, notFound } from './errors.js'
import { EMPLOYER_INCLUDE } from './includes.js'
import { pageArgs, pageResult } from './shared.js'

/** The one business this person belongs to (their first membership), as its own members see it. */
export async function getOwnBusiness(prisma, viewer) {
  const employerId = viewer?.employerIds?.[0]
  if (!employerId) return null
  const row = await prisma.employer.findUnique({ where: { id: employerId }, include: EMPLOYER_INCLUDE })
  const member = await prisma.employerMember.findUnique({ where: { employerId_userId: { employerId, userId: viewer.userId } } })
  const business = projectEmployer(row, viewer)
  return business ? { ...business, role: member?.role ?? 'member' } : null
}

/**
 * Any signed in person (Google or WhatsApp), one business per person, never linked to an existing name.
 * Google is not required (22 Dec 2026): the business phone is confirmed by a WhatsApp code (spec 0013 AC-4)
 * and our team approves every business before it can send a requirement.
 */
export async function signUpBusiness(prisma, viewer, input) {
  if (!viewer?.userId) throw forbidden()
  if (viewer.employerIds?.length) throw new MarketplaceError(409, { error: 'already_has_business', message: 'You already have a business on YZI Works.' })
  try {
    await createEmployer(prisma, viewer, input)
  } catch (err) {
    // The name is on file already (an HR made company or another sign up): say so, never link to it.
    if (err instanceof MarketplaceError && err.status === 409 && err.body?.error === 'conflict') {
      throw new MarketplaceError(409, { error: 'name_taken', message: 'A business with this name is already on YZI Works. If it is yours, please contact us.' })
    }
    throw err
  }
  return getOwnBusiness(prisma, { ...viewer, employerIds: (await prisma.employerMember.findMany({ where: { userId: viewer.userId }, select: { employerId: true } })).map((m) => m.employerId) })
}

/** Admin queue: businesses by approval status with who signed them up (name and email only). */
export async function listEmployerRequests(prisma, viewer, { status, cursor, limit } = {}) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const args = pageArgs({ cursor, limit })
  const rows = await prisma.employer.findMany({ where: status ? { approvalStatus: status } : {}, include: EMPLOYER_INCLUDE, ...args })
  const members = await prisma.employerMember.findMany({
    where: { employerId: { in: rows.map((r) => r.id) }, role: 'owner' },
    include: { user: { select: { name: true, email: true } } },
  })
  const owners = new Map(members.map((m) => [m.employerId, { name: m.user.name, email: m.user.email }]))
  const items = rows.map((r) => ({ ...projectEmployer(r, viewer), owner: owners.get(r.id) ?? null }))
  return pageResult(rows, items, args.take)
}

export async function getEmployerForAdmin(prisma, viewer, id) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const row = await prisma.employer.findUnique({ where: { id: String(id) }, include: EMPLOYER_INCLUDE })
  if (!row) throw notFound()
  return projectEmployer(row, viewer)
}
