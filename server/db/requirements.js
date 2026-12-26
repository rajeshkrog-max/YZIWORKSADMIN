// A business sends what it needs (spec 0012 calls 9 and 10). It arrives as `submitted`: never on the job
// board and never visible. HR accepts it as a draft or rejects it with a reason, then publishes by hand.
import { isAdminViewer, projectOpportunity } from '../../netlify/lib/marketplace/projections.js'
import { actorOf, logChanges } from './activity.js'
import { DEMO_BLOCKED } from '../../netlify/lib/marketplace/demoAccounts.js'
import { MarketplaceError, forbidden, invalid } from './errors.js'
import { OPPORTUNITY_INCLUDE } from './includes.js'
import { createOpportunity, listForEmployer } from './opportunities.js'
import { inTransaction, scalarsOf } from './shared.js'
import { jobForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'

const approvedEmployerOf = (viewer) => {
  const id = viewer?.approvedEmployerIds?.[0]
  if (!id) throw forbidden()
  return id
}

/** The fields a business may send; everything else (flags, status, owner) is ignored. */
export async function submitRequirement(prisma, viewer, input) {
  if (viewer?.isDemo) throw new MarketplaceError(403, DEMO_BLOCKED)
  const employerId = approvedEmployerOf(viewer)
  if (isAdminViewer(viewer)) throw forbidden() // admins add jobs through HR, not as a business
  if (input?.showName !== undefined && typeof input.showName !== 'boolean') throw invalid('show_name')
  // Spec 0020 (AC-1, AC-6, AC-9 to AC-11): the job rules, with the field codes this page already reads.
  marketplaceFields(jobForm, input, { codes: { payMinPaise: 'pay_min_paise', payMaxPaise: 'pay_max_paise' } })
  const created = await createOpportunity(prisma, viewer, { ...input, employerId })
  // "Show our company name" decides the job's own Masked switch (call 10); HR can still change it.
  const masked = input?.showName !== true
  const row = await inTransaction(prisma, async (tx) => {
    const before = await tx.opportunity.findUnique({ where: { id: created.id } })
    const after = await tx.opportunity.update({ where: { id: created.id }, data: { masked } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'opportunity', entityId: created.id, before: scalarsOf(before), after: scalarsOf(after) })
    return tx.opportunity.findUnique({ where: { id: created.id }, include: OPPORTUNITY_INCLUDE })
  })
  return ownView(row, viewer)
}

const ownView = (row, viewer) => {
  const view = projectOpportunity(row, viewer)
  return view ? { ...view, masked: row.masked } : null
}

/** This business's requirements in any status, newest first. */
export async function listOwnRequirements(prisma, viewer, { cursor } = {}) {
  const employerId = approvedEmployerOf(viewer)
  const page = await listForEmployer(prisma, viewer, { employerId, cursor })
  return page
}
