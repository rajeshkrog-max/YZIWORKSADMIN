// Creates (once) and signs in the demo accounts from netlify/lib/marketplace/demoAccounts.js. Nothing here
// grants rights: no admin grant, no verified email, so resolveViewer can never make them HR, admin or owner.
import { PROFILE_CONSENT_VERSION } from '../../netlify/lib/marketplace/consentText.js'
import { SYSTEM_ACTOR, logCreate } from './activity.js'
import { inTransaction } from './shared.js'

const BIRTH = new Date('1995-01-01T00:00:00.000Z')

async function tagId(tx, kind, slug) {
  const where = slug ? { kind, slug, active: true } : { kind, active: true }
  return (await tx.tag.findFirst({ where, orderBy: { slug: 'asc' }, select: { id: true } }))?.id ?? null
}

async function ensureProfile(tx, user) {
  if (await tx.candidateProfile.findUnique({ where: { userId: user.id } })) return
  const cityTagId = await tagId(tx, 'city', 'pune')
  const profile = await tx.candidateProfile.create({
    data: {
      userId: user.id,
      headline: 'Customer support and sales associate',
      about: 'This is a demo profile. Three years in retail and phone support, comfortable with billing, Hindi and English.',
      workMode: 'remote',
      cityTagId,
      yearsExperience: 3,
      availability: 'available_now',
    },
  })
  const tags = [await tagId(tx, 'engagement_type'), ...(await tx.tag.findMany({ where: { kind: 'skill', active: true }, take: 3, orderBy: { slug: 'asc' }, select: { id: true } })).map((t) => t.id)].filter(Boolean)
  for (const id of tags) await tx.profileTag.create({ data: { profileId: profile.id, tagId: id } })
  await tx.consent.create({ data: { userId: user.id, purpose: 'profile_processing', policyVersion: PROFILE_CONSENT_VERSION } })
  await logCreate(tx, { actor: SYSTEM_ACTOR, entityType: 'candidate_profile', entityId: profile.id })
}

async function ensureBusiness(tx, user, name) {
  if (await tx.employerMember.findFirst({ where: { userId: user.id } })) return
  const employer = await tx.employer.create({
    data: { name: 'Demo Business (sample)', maskedLabel: 'A growing company', showName: true, contactName: name, approvalStatus: 'approved', approvedAt: new Date() },
  })
  await tx.employerMember.create({ data: { employerId: employer.id, userId: user.id, role: 'owner' } })
  await logCreate(tx, { actor: SYSTEM_ACTOR, entityType: 'employer', entityId: employer.id })
}

/** → { user, revokedAt } like a normal sign in. `account` is one entry of DEMO_ACCOUNTS. */
export async function signInDemo(prisma, account) {
  return inTransaction(prisma, async (tx) => {
    const now = new Date()
    let user = await tx.user.findUnique({ where: { email: account.email } })
    if (!user) {
      user = await tx.user.create({ data: { email: account.email, name: account.name, birthDate: BIRTH, lastSignInAt: now, lastActiveAt: now } })
      await logCreate(tx, { actor: SYSTEM_ACTOR, entityType: 'user', entityId: user.id })
    } else {
      user = await tx.user.update({ where: { id: user.id }, data: { lastSignInAt: now, lastActiveAt: now } })
    }
    if (account.kind === 'candidate') await ensureProfile(tx, user)
    if (account.kind === 'business') await ensureBusiness(tx, user, account.name)
    return { user, created: false, claimed: false, revokedAt: user.sessionsRevokedAt ? user.sessionsRevokedAt.getTime() : null }
  })
}
