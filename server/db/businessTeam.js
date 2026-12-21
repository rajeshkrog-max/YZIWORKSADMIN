// A business's team (spec 0014): the owner adds colleagues by email, they sign in with Google using that exact
// email and share the business. Same idea as the recruitment Team (spec 0013 AC-12): an email with no account
// gets a waiting account, and membership only counts once the email is proved (see viewer.js).
import { actorOf, logCreate, logEvent } from './activity.js'
import { MarketplaceError, conflict, forbidden, invalid, isUniqueViolation, noAccount, notFound } from './errors.js'
import { inTransaction } from './shared.js'
import { normaliseEmail } from './users.js'

export const MAX_TEAM = 10

async function myMembership(db, viewer) {
  const employerId = viewer?.employerIds?.[0]
  if (!viewer?.userId || !employerId) throw notFound()
  const mine = await db.employerMember.findUnique({ where: { employerId_userId: { employerId, userId: viewer.userId } } })
  if (!mine) throw notFound()
  return mine
}

/** The people on my business: name, email, role, whether they have signed in yet. Any member can read it. */
export async function listBusinessTeam(prisma, viewer) {
  const mine = await myMembership(prisma, viewer)
  const rows = await prisma.employerMember.findMany({
    where: { employerId: mine.employerId },
    include: { user: { select: { id: true, name: true, email: true, emailVerifiedAt: true, erasedAt: true } } },
    orderBy: { createdAt: 'asc' },
  })
  return {
    canManage: mine.role === 'owner',
    max: MAX_TEAM,
    items: rows
      .filter((m) => !m.user.erasedAt)
      .map((m) => ({ userId: m.userId, name: m.user.name ?? null, email: m.user.email, role: m.role, waiting: m.role !== 'owner' && !m.user.emailVerifiedAt, you: m.userId === viewer.userId })),
  }
}

/** Owner only. → { userId, email }. The colleague must sign in with Google using that exact email. */
export async function inviteBusinessMember(prisma, viewer, { email }) {
  const mine = await myMembership(prisma, viewer)
  if (mine.role !== 'owner') throw forbidden()
  const clean = typeof email === 'string' ? normaliseEmail(email) : ''
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 254) throw invalid('email')
  try {
    return await inTransaction(prisma, async (tx) => {
      if ((await tx.employerMember.count({ where: { employerId: mine.employerId } })) >= MAX_TEAM) {
        throw new MarketplaceError(409, { error: 'team_full', message: `A business can have up to ${MAX_TEAM} people.` })
      }
      let target = await tx.user.findUnique({ where: { email: clean }, select: { id: true, erasedAt: true, erasureRequestedAt: true } })
      if (target && (target.erasedAt || target.erasureRequestedAt)) throw noAccount()
      if (!target) {
        target = await tx.user.create({ data: { email: clean }, select: { id: true } })
        await logCreate(tx, { actor: actorOf(viewer), entityType: 'user', entityId: target.id })
      }
      // One business per person (spec 0013): someone who already has a business cannot also join this one.
      if (await tx.employerMember.findFirst({ where: { userId: target.id }, select: { id: true } })) {
        throw new MarketplaceError(409, { error: 'already_has_business', message: 'That person is already part of a business on YZI Works.' })
      }
      const member = await tx.employerMember.create({ data: { employerId: mine.employerId, userId: target.id, role: 'member' } })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'employer_member', entityId: member.id })
      return { userId: target.id, email: clean }
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

/** Owner only. The owner themselves cannot be removed. */
export async function removeBusinessMember(prisma, viewer, { userId }) {
  const mine = await myMembership(prisma, viewer)
  if (mine.role !== 'owner') throw forbidden()
  return inTransaction(prisma, async (tx) => {
    const target = await tx.employerMember.findUnique({ where: { employerId_userId: { employerId: mine.employerId, userId: String(userId) } } })
    if (!target) throw notFound()
    if (target.role === 'owner') throw new MarketplaceError(409, { error: 'owner_cannot_be_removed', message: 'The owner of a business cannot be removed.' })
    await tx.employerMember.delete({ where: { id: target.id } })
    await logEvent(tx, { actor: actorOf(viewer), entityType: 'employer_member', entityId: target.id, action: 'removed' })
    return { ok: true }
  })
}
