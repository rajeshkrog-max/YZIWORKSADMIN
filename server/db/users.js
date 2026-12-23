// Users (spec 0006, AC-3, AC-4, AC-20, calls 9, 16 and 21). Feature 15 owns sign in and calls these after
// it has checked Google's token or MSG91's OTP on the server.
//
// AC-20: one email is one account, whichever way the person signs in ("Sign in paths" in the spec).
// Google proves the email, a WhatsApp OTP proves the phone, and a typed email proves nothing on its own.
// Every path locks the rows it reads, decides once, and writes nothing when it refuses.
//
// AC-3: no two users share an email (ignoring case, citext), a phone or a google_sub. A write that
// would break one answers 409 conflict, writes nothing and merges no account.
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import {
  confirmPhone,
  conflict,
  conflictNamed,
  emailNotVerified,
  forbidden,
  googleSignInRequired,
  invalid,
  isUniqueViolation,
  noAccount,
  notFound,
  phoneMismatch,
  unprocessable,
} from './errors.js'
import { dateColumn, inTransaction, textOrNull } from './shared.js'
import { email as emailKind, indianMobile } from '../../netlify/lib/fields/kinds.js'

/** Trimmed, lower cased and shape checked by the shared email rule (spec 0020, AC-7). */
export function normaliseEmail(value) {
  const r = emailKind.safeParse(value ?? '')
  if (!r.success) throw invalid('email')
  return r.data
}

/** "+91" plus 10 digits by the shared indianMobile rule ("+91 98…", "91…", "098…" or 10 digits); anything else is invalid. */
export function normaliseIndianPhone(phone) {
  const r = indianMobile.safeParse(phone ?? '')
  if (!r.success) throw invalid('phone')
  return `+91${r.data}`
}

const userActor = (user) => ({ id: user.id, kind: 'user' })

async function rethrowConflict(work) {
  try {
    return await work()
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict()
    throw err
  }
}

/** A phone as the screen may show it: "…" and the last 4 digits, nothing more. */
export const phoneHint = (phone) => `…${String(phone).slice(-4)}`

/**
 * Lock every user row this sign in reads (call 21: lock, then decide once, as call 20 does). One
 * statement in id order, so two sign ins that touch the same rows never wait on each other in a cycle.
 * A row that does not exist yet cannot be locked: two first sign ins at once meet the unique index (409).
 */
async function lockUsers(tx, { id = null, email = null, phone = null, googleSub = null }) {
  await tx.$queryRaw`SELECT id FROM users
    WHERE id = ${id}::uuid OR email = ${email}::citext OR phone = ${phone}::text OR google_sub = ${googleSub}::text
    ORDER BY id FOR UPDATE`
}

function requireOtp(msg91Verified) {
  if (msg91Verified !== true) throw unprocessable('phone_not_verified')
}

/** What every successful sign in writes ("Sign in paths"): last sign in, last active once a day, an empty name. */
function signInData(user, now, name) {
  const data = { lastSignInAt: now }
  if (!user.lastActiveAt || indiaToday(user.lastActiveAt) !== indiaToday(now)) data.lastActiveAt = now
  if (name && !user.name) data.name = name
  return data
}

const revokedAtOf = (user) => (user.sessionsRevokedAt ? user.sessionsRevokedAt.getTime() : null)

async function createOnSignIn(tx, data, now) {
  const user = await tx.user.create({ data: { ...data, lastSignInAt: now, lastActiveAt: now } })
  await logCreate(tx, { actor: userActor(user), entityType: 'user', entityId: user.id })
  return { user, created: true, claimed: false, revokedAt: null }
}

async function updateOnSignIn(tx, before, data, { claimed = false } = {}) {
  const user = await tx.user.update({ where: { id: before.id }, data })
  await logChanges(tx, { actor: userActor(before), entityType: 'user', entityId: before.id, before, after: user })
  return { user, created: false, claimed, revokedAt: revokedAtOf(user) }
}

/**
 * AC-20 (a). Google proves the email. `emailVerified` is Google's own `email_verified`, checked on the
 * server by feature 15. `phoneOnFile` answers the confirm step: `{ confirm: true, phone, msg91Verified: true }`
 * or `{ remove: true }`; it is needed only when Google first verifies an account that holds a phone.
 *
 * → { user, created, claimed, revokedAt }. A claim (first verification) sets sessions_revoked_at, so every
 * older session becomes a guest; feature 15 stamps the new session with issuedAt >= revokedAt.
 */
export async function signInWithGoogle(prisma, { email, emailVerified, googleSub, name, phoneOnFile } = {}) {
  if (emailVerified !== true) throw emailNotVerified()
  const cleanEmail = normaliseEmail(email)
  const sub = textOrNull(googleSub)
  if (!sub) throw invalid('google_sub')
  const cleanName = textOrNull(name)
  let confirmPhoneNumber = null
  if (phoneOnFile?.confirm === true) {
    requireOtp(phoneOnFile.msg91Verified)
    confirmPhoneNumber = normaliseIndianPhone(phoneOnFile.phone)
  } else if (phoneOnFile != null && phoneOnFile.remove !== true) {
    throw invalid('phone_on_file')
  }

  return rethrowConflict(() =>
    inTransaction(prisma, async (tx) => {
      await lockUsers(tx, { email: cleanEmail, googleSub: sub })
      const byEmail = await tx.user.findUnique({ where: { email: cleanEmail } })
      const bySub = await tx.user.findUnique({ where: { googleSub: sub }, select: { id: true } })
      // The Google account belongs to someone else: never merge.
      if (bySub && bySub.id !== byEmail?.id) throw conflict()
      const now = new Date()
      if (!byEmail) {
        return createOnSignIn(tx, { email: cleanEmail, name: cleanName ?? '', googleSub: sub, emailVerifiedAt: now }, now)
      }
      // A different Google account already holds this email.
      if (byEmail.googleSub && byEmail.googleSub !== sub) throw conflict()
      const data = signInData(byEmail, now, cleanName)
      if (byEmail.googleSub === sub) return updateOnSignIn(tx, byEmail, data)
      if (byEmail.emailVerifiedAt) {
        // Verified some other way (email codes, later) but never by Google: that way did its own claim,
        // so Google only links. Not reachable today: only Google sets email_verified_at (call 16).
        return updateOnSignIn(tx, byEmail, { ...data, googleSub: sub })
      }
      // The claim: Google verifies this account for the first time. A phone on file must be confirmed
      // with its OTP or removed, because a stranger may have bound it with a typed sign in.
      if (byEmail.phone) {
        if (confirmPhoneNumber) {
          if (confirmPhoneNumber !== byEmail.phone) throw invalid('phone')
        } else if (phoneOnFile?.remove === true) {
          data.phone = null
        } else {
          throw confirmPhone(phoneHint(byEmail.phone))
        }
      }
      return updateOnSignIn(tx, byEmail, { ...data, googleSub: sub, emailVerifiedAt: now, sessionsRevokedAt: now }, { claimed: true })
    }),
  )
}

/**
 * AC-20 (b). A WhatsApp number alone signs in to the account that holds it. `msg91Verified` is true only
 * when MSG91 verified exactly this number (feature 15, `msg91NumberMatches`). No such account → 404 no_account.
 */
export async function signInWithPhone(prisma, { phone, msg91Verified } = {}) {
  requireOtp(msg91Verified)
  const cleanPhone = normaliseIndianPhone(phone)
  return inTransaction(prisma, async (tx) => {
    await lockUsers(tx, { phone: cleanPhone })
    const user = await tx.user.findUnique({ where: { phone: cleanPhone } })
    if (!user) throw noAccount()
    return updateOnSignIn(tx, user, signInData(user, new Date(), null))
  })
}

/**
 * AC-20 (c). A typed email is a claim and the WhatsApp OTP is the proof: it reaches an existing account
 * only with that account's own phone. A new email creates the account with both; an account with no phone
 * and an email nobody verified binds the number; an account Google verified never takes a number this way.
 */
export async function signInWithTypedEmail(prisma, { email, name, phone, msg91Verified } = {}) {
  requireOtp(msg91Verified)
  const cleanEmail = normaliseEmail(email)
  const cleanPhone = normaliseIndianPhone(phone)
  const cleanName = textOrNull(name)
  return rethrowConflict(() =>
    inTransaction(prisma, async (tx) => {
      await lockUsers(tx, { email: cleanEmail, phone: cleanPhone })
      const byEmail = await tx.user.findUnique({ where: { email: cleanEmail } })
      const byPhone = await tx.user.findUnique({ where: { phone: cleanPhone }, select: { id: true } })
      const now = new Date()
      if (!byEmail) {
        if (byPhone) throw conflict()
        return createOnSignIn(tx, { email: cleanEmail, name: cleanName ?? '', phone: cleanPhone }, now)
      }
      const data = signInData(byEmail, now, cleanName)
      if (byEmail.phone === cleanPhone) return updateOnSignIn(tx, byEmail, data)
      if (byEmail.phone) throw phoneMismatch()
      if (byEmail.emailVerifiedAt) throw googleSignInRequired()
      if (byPhone) throw conflict()
      return updateOnSignIn(tx, byEmail, { ...data, phone: cleanPhone })
    }),
  )
}

/**
 * Spec 0013 AC-10, AC-11: a signed in person with no Google account links one. The caller has checked the
 * Google token (`verifyGoogleAccount`) and a fresh WhatsApp code for the account's own number
 * (`msg91Verified`); `oldEmailHasGoogleReport` says a Sera report made with Google sits on the current email.
 * The Google email becomes the account email and the account is verified; every older session is signed out
 * (`sessionsRevokedAt`). Refused with nothing changed when the Google account or its email belongs to another
 * account (409 google_in_use), a Google made Sera report sits on the old email (409 sera_report_on_old_email),
 * the account already has Google (409 already_linked) or it holds a role and the emails differ (409
 * role_needs_same_email: a role invited by email must never move to another address).
 * → { user, revokedAt }
 */
export async function linkGoogleAccount(prisma, viewer, { email, emailVerified, googleSub, name, msg91Verified, oldEmailHasGoogleReport = false } = {}) {
  if (!viewer?.userId) throw forbidden()
  requireOtp(msg91Verified)
  if (emailVerified !== true) throw emailNotVerified()
  const cleanEmail = normaliseEmail(email)
  const sub = textOrNull(googleSub)
  if (!sub) throw invalid('google_sub')
  const cleanName = textOrNull(name)
  return rethrowConflict(() =>
    inTransaction(prisma, async (tx) => {
      await lockUsers(tx, { id: viewer.userId, email: cleanEmail, googleSub: sub })
      const before = await tx.user.findUnique({ where: { id: viewer.userId } })
      if (!before || before.erasedAt || before.erasureRequestedAt) throw notFound()
      if (before.googleSub) throw conflictNamed('already_linked')
      const bySub = await tx.user.findUnique({ where: { googleSub: sub }, select: { id: true } })
      const byEmail = await tx.user.findUnique({ where: { email: cleanEmail }, select: { id: true } })
      if (bySub || (byEmail && byEmail.id !== before.id)) throw conflictNamed('google_in_use')
      const sameEmail = before.email.toLowerCase() === cleanEmail
      if (!sameEmail) {
        if (oldEmailHasGoogleReport) throw conflictNamed('sera_report_on_old_email')
        if (await tx.adminGrant.findFirst({ where: { userId: before.id, revokedAt: null }, select: { id: true } })) {
          throw conflictNamed('role_needs_same_email')
        }
      }
      const now = new Date()
      const data = { email: cleanEmail, googleSub: sub, emailVerifiedAt: now, sessionsRevokedAt: now, lastSignInAt: now }
      if (cleanName && !before.name) data.name = cleanName
      const after = await tx.user.update({ where: { id: before.id }, data })
      await logChanges(tx, { actor: actorOf(viewer), entityType: 'user', entityId: before.id, before, after, reason: 'google_linked' })
      return { user: after, revokedAt: now.getTime() }
    }),
  )
}

/**
 * Remove the signed in person's phone and sign out every older session (call 21). Returns the user row;
 * its `sessionsRevokedAt` is the revokedAt feature 15 stamps the caller's new session with. No phone on
 * file → the row unchanged, nothing revoked.
 */
export async function removePhone(prisma, viewer) {
  if (!viewer?.userId) throw forbidden()
  return inTransaction(prisma, async (tx) => {
    await lockUsers(tx, { id: viewer.userId })
    const before = await tx.user.findUnique({ where: { id: viewer.userId } })
    if (!before) throw notFound()
    if (!before.phone) return before
    const after = await tx.user.update({ where: { id: before.id }, data: { phone: null, sessionsRevokedAt: new Date() } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'user', entityId: before.id, before, after })
    return after
  })
}

/** Store a phone only after the server checked its WhatsApp OTP (AC-3, call 9). */
export async function setVerifiedPhone(prisma, viewer, { phone, msg91Verified }) {
  if (!viewer?.userId) throw forbidden()
  requireOtp(msg91Verified)
  const clean = normaliseIndianPhone(phone)
  return rethrowConflict(() =>
    inTransaction(prisma, async (tx) => {
      const before = await tx.user.findUnique({ where: { id: viewer.userId } })
      if (!before) throw notFound()
      if (before.phone === clean) return before
      const after = await tx.user.update({ where: { id: before.id }, data: { phone: clean } })
      await logChanges(tx, { actor: actorOf(viewer), entityType: 'user', entityId: before.id, before, after })
      return after
    }),
  )
}

/** The person's own birth date, YYYY-MM-DD, not in the future (India time). */
export async function setBirthDate(prisma, viewer, date, { today = indiaToday() } = {}) {
  if (!viewer?.userId) throw forbidden()
  const value = dateColumn(date, 'birth_date')
  if (!value || value.toISOString().slice(0, 10) > today) throw invalid('birth_date')
  return inTransaction(prisma, async (tx) => {
    const before = await tx.user.findUnique({ where: { id: viewer.userId } })
    if (!before) throw notFound()
    const after = await tx.user.update({ where: { id: before.id }, data: { birthDate: value } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'user', entityId: before.id, before, after })
    return after
  })
}
