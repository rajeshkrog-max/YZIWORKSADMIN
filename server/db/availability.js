// A candidate keeps their availability current in one tap (scope 34, spec 0012 call 13).
// The full profile form can change it too; this is the small, always allowed path.
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { isStale, readAvailabilityInput } from '../../netlify/lib/marketplace/availability.js'
import { availabilityForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'
import { actorOf, logChanges } from './activity.js'
import { forbidden, invalid, unprocessable } from './errors.js'
import { dateColumn, inTransaction, scalarsOf } from './shared.js'
import { updateVersioned } from './versioned.js'

const view = (p) =>
  p
    ? {
        availability: p.availability,
        availableFrom: p.availableFrom ? p.availableFrom.toISOString().slice(0, 10) : null,
        updatedAt: p.availabilityUpdatedAt.toISOString(),
        stale: isStale(p.availabilityUpdatedAt),
      }
    : null

/** The viewer's availability, or null when they have no profile yet. */
export async function getAvailability(prisma, viewer) {
  if (!viewer?.userId) throw forbidden()
  return view(await prisma.candidateProfile.findUnique({ where: { userId: viewer.userId } }))
}

/** Saving the same value again is a real answer ("still right"), so the date always moves. */
export async function setAvailability(prisma, viewer, body, { today = indiaToday() } = {}) {
  if (!viewer?.userId) throw forbidden()
  const parsed = readAvailabilityInput(body, today)
  if (!parsed.ok) throw invalid(parsed.field)
  const { availability, availableFrom } = parsed.value
  return inTransaction(prisma, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: viewer.userId }, include: { candidateProfile: true } })
    if (!user || user.erasedAt) throw forbidden()
    if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
    const before = user.candidateProfile
    if (!before) throw unprocessable('profile_required')
    // Spec 0020 (AC-11, AC-12): today to a year ahead, unless the stored date is sent back unchanged.
    // availableFrom counts only with 'available_from', as the reader above treats it.
    marketplaceFields(availabilityForm, { ...body, availableFrom: body?.availability === 'available_from' ? body.availableFrom : null }, {
      today,
      before: { availability: before.availability, availableFrom: before.availableFrom ? before.availableFrom.toISOString().slice(0, 10) : null },
    })
    const after = await updateVersioned(tx, 'candidateProfile', {
      id: before.id,
      version: before.version,
      data: {
        availability,
        availableFrom: availableFrom ? dateColumn(availableFrom, 'available_from') : null,
        availabilityUpdatedAt: new Date(),
      },
    })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'candidate_profile', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
    return view(after)
  })
}
