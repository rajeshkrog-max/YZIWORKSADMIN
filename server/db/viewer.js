// Who is asking (spec 0006, "Interface surface", viewer.js; AC-17, AC-20). Every route resolves the viewer
// from the signed in session (feature 15: user id, issuedAt, method) and passes it to repositories and
// projections.
//
// A session is valid only when it carries `issuedAt` (epoch milliseconds) no earlier than the user's
// `sessions_revoked_at` (call 21): a Google claim and a phone removal sign out every older session, while
// the session the same request issues (stamped with the returned revokedAt) still resolves as the user.
// Rights never depend on how the session signed in, with one exception: owner actions need a `google`
// session, so an owner signed in by WhatsApp is an admin.
//
// Admin rights need a verified email (set only by Google sign in, call 16): an owner is a verified user
// whose email is in MARKETPLACE_OWNER_EMAILS; an admin is an owner or a verified user with an active
// admin_grants row whose role is `admin`. Spec 0007 (AC-1): an active `hr` grant gives HR rights only
// (jobs, imports, applicants), never admin. A typed email can never become an admin or HR.
import { GUEST_VIEWER } from '../../netlify/lib/marketplace/projections.js'
import { isDemoEmail } from '../../netlify/lib/marketplace/demoAccounts.js'

/** MARKETPLACE_OWNER_EMAILS as a Set of lower case emails. Empty means no owner. */
export function parseOwnerEmails(value = process.env.MARKETPLACE_OWNER_EMAILS) {
  return new Set(
    String(value ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  )
}

/**
 * True when the email is an owner: listed exactly, or its domain is listed as "@domain" (for example
 * "@youngzoneindia.com"). Still needs a Google verified email, see resolveViewer.
 */
export function isOwnerEmail(owners, email) {
  const e = String(email ?? '').trim().toLowerCase()
  if (!e) return false
  const at = e.lastIndexOf('@')
  return owners.has(e) || (at > 0 && owners.has(e.slice(at)))
}

/** The viewer for the system itself (the suspension cascade, the erasure sweep, the scorer). */
export const SYSTEM_VIEWER = Object.freeze({ ...GUEST_VIEWER, primaryKind: 'system', system: true })

/** The ways a session can sign in (feature 15 stamps one on every session). */
export const SESSION_METHODS = Object.freeze(['google', 'phone'])

/**
 * { userId, primaryKind, isOwner, isAdmin, isHr, canManageJobs, emailVerified, employerIds, approvedEmployerIds,
 *   candidateProfileId }.
 * No id, no valid `issuedAt`, a session issued before `sessions_revoked_at`, an unknown id or an erased user
 * resolve to the guest viewer. `sessions_revoked_at` is read fresh on every call.
 */
export async function resolveViewer(prisma, { userId, issuedAt, method } = {}, { ownerEmails = parseOwnerEmails() } = {}) {
  if (!userId) return GUEST_VIEWER
  const issued = typeof issuedAt === 'number' ? issuedAt : Number.NaN
  if (!Number.isFinite(issued)) return GUEST_VIEWER
  const user = await prisma.user.findUnique({
    where: { id: String(userId) },
    select: {
      id: true,
      email: true,
      emailVerifiedAt: true,
      erasedAt: true,
      sessionsRevokedAt: true,
      adminGrants: { where: { revokedAt: null }, select: { id: true, role: true } },
      memberships: { select: { employerId: true, role: true, employer: { select: { approvalStatus: true } } } },
      candidateProfile: { select: { id: true } },
    },
  })
  if (!user || user.erasedAt) return GUEST_VIEWER
  if (user.sessionsRevokedAt && issued < user.sessionsRevokedAt.getTime()) return GUEST_VIEWER

  const demo = isDemoEmail(user.email)
  // A demo account never counts as verified, so it can never hold owner, admin or HR rights.
  const emailVerified = Boolean(user.emailVerifiedAt) && !demo
  const ownerAccount = emailVerified && isOwnerEmail(ownerEmails, user.email)
  // Owner actions need a Google session; an owner signed in another way still acts as an admin.
  const isOwner = ownerAccount && method === 'google'
  const isAdmin = ownerAccount || (emailVerified && user.adminGrants.some((g) => g.role === 'admin'))
  const isHr = !isAdmin && emailVerified && user.adminGrants.some((g) => g.role === 'hr')
  // Spec 0014: an invited team member (role member) counts only once their email is proved (Google), so typing
  // an invited address on the typed email sign in never opens someone else's business. The owner who signed
  // the business up keeps working without Google (22 Dec 2026).
  const memberships = user.memberships.filter((m) => m.role === 'owner' || emailVerified)
  const employerIds = memberships.map((m) => m.employerId)
  const approvedEmployerIds = memberships.filter((m) => m.employer.approvalStatus === 'approved').map((m) => m.employerId)
  const primaryKind = isOwner ? 'owner' : isAdmin ? 'admin' : isHr ? 'hr' : employerIds.length ? 'employer' : 'candidate'

  return Object.freeze({
    userId: user.id,
    primaryKind,
    isOwner,
    isAdmin,
    isHr,
    canManageJobs: isAdmin || isHr,
    emailVerified,
    isDemo: demo,
    employerIds: Object.freeze(employerIds),
    approvedEmployerIds: Object.freeze(approvedEmployerIds),
    candidateProfileId: user.candidateProfile?.id ?? null,
  })
}
