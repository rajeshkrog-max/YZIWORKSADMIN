// The link from a marketplace user to their Sera Interview (spec 0006, call 21, AC-4 (c), AC-17).
// It is not a table: Sera's own session files are read, read only, through Sera's `listSessions`.
//
// An email is proven when `email_verified_at` is set (a Google sign in here), or when any Sera session for
// that email has `emailVerified === true` (Sera sets it only for a Google sign in there). A phone match is
// never proof: Sera's login does not tie its OTP to the typed number (spec 0006, Follow-up).
//
// Sera sessions carry no creation time, so when several Google sessions of one email have a report, the
// one that email's reservation names wins; file order never decides.
//
// Reading every session file is slow, so this is for detail views only, never per list row. A read error
// counts as "not proven" and logs its code only, never an email.

const cleanEmail = (email) => String(email ?? '').trim().toLowerCase()

/** Sera's store, loaded only when needed: importing it creates the data folders. */
async function seraStore() {
  return import('../store.js')
}

async function defaultListSessions() {
  return (await seraStore()).listSessions()
}

async function defaultGetReservation(email) {
  return (await seraStore()).getReservation(email)
}

/** The Google signed Sera sessions of `email`, or null when Sera could not be read. */
async function googleSessionsOf(email, listSessions) {
  const target = cleanEmail(email)
  if (!target) return []
  let sessions
  try {
    sessions = await listSessions()
  } catch (err) {
    console.error('[marketplace] sera sessions read failed:', err?.code || 'error')
    return null
  }
  return (Array.isArray(sessions) ? sessions : []).filter((s) => s && cleanEmail(s.email) === target && s.emailVerified === true)
}

/** True when the user's email is proven (AC-4 (c)). `user` needs `email` and `emailVerifiedAt`. */
export async function emailProven(user, { listSessions = defaultListSessions } = {}) {
  if (!user) return false
  if (user.emailVerifiedAt) return true
  const sessions = await googleSessionsOf(user.email, listSessions)
  return Boolean(sessions?.length)
}

/**
 * The Sera session whose report a profile may show: a Google signed session of `email` that has a
 * `report`. One such session → it. Several → the one `getReservation(email).sessionId` names, else null.
 */
export async function latestGoogleSeraSession(email, { listSessions = defaultListSessions, getReservation = defaultGetReservation } = {}) {
  const sessions = await googleSessionsOf(email, listSessions)
  const withReport = (sessions ?? []).filter((s) => s.report)
  if (withReport.length <= 1) return withReport[0] ?? null
  let reservation = null
  try {
    reservation = await getReservation(cleanEmail(email))
  } catch (err) {
    console.error('[marketplace] sera reservation read failed:', err?.code || 'error')
    return null
  }
  return withReport.find((s) => reservation?.sessionId && s.sessionId === reservation.sessionId) ?? null
}
