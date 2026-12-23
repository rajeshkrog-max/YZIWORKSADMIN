// The one time snapshot of people who already used the Sera Interview (spec 0006 call 7, AC-4).
// Sera sessions carry no creation time, so "existing as of the marketplace launch" can only be fixed by
// copying them once, at that deploy. Each distinct email (lower case, trimmed) becomes a `users` row with
// that email, the first name and legacy_sera_user true. email_verified_at stays empty: the age exemption
// only works once the person signs in with Google. Phones are not copied.
//
// Reads the Sera sessions folder directly and read only, instead of importing server/store.js (which
// creates folders when it loads). Never prints or logs an email.
import fs from 'node:fs/promises'
import path from 'node:path'
import { logCreate, SYSTEM_ACTOR } from './activity.js'
import { isUniqueViolation } from './errors.js'
import { email as emailKind } from '../../netlify/lib/fields/kinds.js'

/** Every session file in `sessionsDir`, parsed. Unreadable or broken files are counted, not thrown. */
export async function readSessions(sessionsDir) {
  let names
  try {
    names = await fs.readdir(sessionsDir)
  } catch (err) {
    if (err.code === 'ENOENT') return { sessions: [], unreadable: 0 }
    throw err
  }
  const sessions = []
  let unreadable = 0
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    try {
      sessions.push(JSON.parse(await fs.readFile(path.join(sessionsDir, name), 'utf8')))
    } catch {
      unreadable++
    }
  }
  return { sessions, unreadable }
}

/** Distinct people from sessions: [{ email, name }], the first non empty first name per email. */
export function legacyPeople(sessions) {
  const byEmail = new Map()
  for (const s of sessions ?? []) {
    const email = String(s?.email ?? '').trim().toLowerCase()
    if (!emailKind.safeParse(email).success) continue // spec 0020: the shared email rule (254 characters at most)
    const name = String(s?.firstName ?? '').trim().slice(0, 100)
    const known = byEmail.get(email)
    if (!known) byEmail.set(email, { email, name })
    else if (!known.name && name) known.name = name
  }
  return [...byEmail.values()]
}

/**
 * Insert each person who has no user row yet; an existing row (any letter case) is left as it is.
 * Idempotent: a second run inserts nothing. Returns { inserted, skipped }.
 */
export async function markLegacyUsers(prisma, people) {
  let inserted = 0
  let skipped = 0
  for (const p of people) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const exists = await tx.user.findUnique({ where: { email: p.email }, select: { id: true } })
        if (exists) return null
        const user = await tx.user.create({ data: { email: p.email, name: p.name, legacySeraUser: true } })
        await logCreate(tx, { actor: SYSTEM_ACTOR, entityType: 'user', entityId: user.id, reason: 'legacy_sera_snapshot' })
        return user
      })
      if (created) inserted++
      else skipped++
    } catch (err) {
      // Signed in to the marketplace at the same moment: their row wins.
      if (!isUniqueViolation(err)) throw err
      skipped++
    }
  }
  return { inserted, skipped }
}
