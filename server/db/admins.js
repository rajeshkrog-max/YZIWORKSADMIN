// Admin and HR grants (spec 0006, AC-17; spec 0007, AC-1). Owners are the verified emails in MARKETPLACE_OWNER_EMAILS; only they
// grant or revoke admin rights, an owner can never be revoked, a user has at most one active grant
// (partial unique admin_grants_one_active), and each grant and revoke is logged.
import { actorOf, logEvent } from './activity.js'
import { conflict, conflictNamed, emailNotVerified, forbidden, invalid, isUniqueViolation, noAccount, notFound } from './errors.js'
import { inTransaction } from './shared.js'
import { normaliseEmail } from './users.js'
import { isOwnerEmail, parseOwnerEmails } from './viewer.js'

function requireOwner(viewer) {
  if (!viewer?.isOwner) throw forbidden()
}

export const GRANT_ROLES = ['admin', 'hr']

/**
 * Give `userId` (or the account of `email`) the role `role` (spec 0007 AC-1; `admin` by default, as in
 * spec 0006). A different active role is revoked first, in the same transaction, so the user still holds
 * one active grant. Asking for the role the user already holds is a 409. The target must exist (404
 * no_account) and, when named by email, have a verified email (422 email_not_verified): a typed email
 * can never hold a role.
 */
export async function grantRole(prisma, viewer, { userId, email, role = 'admin' }) {
  requireOwner(viewer)
  if (!GRANT_ROLES.includes(role)) throw invalid('role')
  try {
    return await inTransaction(prisma, async (tx) => {
      const where = email ? { email: normaliseEmail(email) } : { id: String(userId) }
      const target = await tx.user.findUnique({
        where,
        select: { id: true, emailVerifiedAt: true, erasedAt: true, erasureRequestedAt: true },
      })
      if (!target || target.erasedAt || target.erasureRequestedAt) throw email ? noAccount() : notFound()
      if (email && !target.emailVerifiedAt) throw emailNotVerified()
      const current = await tx.adminGrant.findFirst({ where: { userId: target.id, revokedAt: null } })
      if (current?.role === role) throw conflict()
      if (current) {
        await tx.adminGrant.update({ where: { id: current.id }, data: { revokedAt: new Date(), revokedById: viewer.userId } })
        await logEvent(tx, { actor: actorOf(viewer), entityType: 'admin_grant', entityId: current.id, action: 'revoked', field: 'role' })
      }
      const grant = await tx.adminGrant.create({ data: { userId: target.id, grantedById: viewer.userId, role } })
      await logEvent(tx, { actor: actorOf(viewer), entityType: 'admin_grant', entityId: grant.id, action: 'granted', field: 'role' })
      return grant
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

/** Spec 0006's admin grant by user id. */
export function grantAdmin(prisma, viewer, { userId }) {
  return grantRole(prisma, viewer, { userId, role: 'admin' })
}

export async function revokeAdmin(prisma, viewer, { userId }, { ownerEmails = parseOwnerEmails() } = {}) {
  requireOwner(viewer)
  return inTransaction(prisma, async (tx) => {
    const target = await tx.user.findUnique({ where: { id: String(userId) }, select: { id: true, email: true } })
    if (!target) throw notFound()
    if (isOwnerEmail(ownerEmails, target.email)) throw conflictNamed('owner_cannot_be_revoked')
    const grant = await tx.adminGrant.findFirst({ where: { userId: target.id, revokedAt: null } })
    if (!grant) throw notFound()
    const revoked = await tx.adminGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date(), revokedById: viewer.userId } })
    await logEvent(tx, { actor: actorOf(viewer), entityType: 'admin_grant', entityId: grant.id, action: 'revoked' })
    return revoked
  })
}

/** Owners only: the active grants with who holds them. */
export async function listAdmins(prisma, viewer) {
  requireOwner(viewer)
  const grants = await prisma.adminGrant.findMany({
    where: { revokedAt: null },
    orderBy: { grantedAt: 'asc' },
    include: { user: { select: { id: true, email: true, name: true, emailVerifiedAt: true } } },
  })
  return grants.map((g) => ({
    grantId: g.id,
    role: g.role,
    userId: g.user.id,
    email: g.user.email,
    name: g.user.name,
    // An unverified holder has no admin rights until they sign in with Google (AC-17).
    emailVerified: Boolean(g.user.emailVerifiedAt),
    grantedById: g.grantedById,
    grantedAt: g.grantedAt.toISOString(),
  }))
}
