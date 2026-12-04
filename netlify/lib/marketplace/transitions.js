// Status maps for every marketplace record (spec 0006, "State transitions"). Pure: no database.
// `server/db/status.js` is the one place that changes a status; it asks this module first.
//
// Actor kinds: 'admin' (an admin or an owner), 'employer' (a member of the owning employer), 'candidate'
// (the candidate themself), 'system'. A rule marked `reason` answers `reason_required` without one.
//
// Two safety rules are never skipped, not even by an admin override (AC-9):
//   1. an opportunity moves to `open` only while its employer is `approved`;
//   2. an engagement is created only from a `selected` application.

const A = 'admin'
const E = 'employer'
const C = 'candidate'
const S = 'system'

/** rule(actors, { reason, guard }) */
const rule = (actors, extra = {}) => ({ actors, reason: false, ...extra })

/** TRANSITIONS[entity][from][to] = rule */
export const TRANSITIONS = {
  employer: {
    pending: { approved: rule([A]), rejected: rule([A], { reason: true }) },
    approved: { suspended: rule([A], { reason: true }) },
    suspended: { approved: rule([A]) },
    rejected: { approved: rule([A]) },
  },
  opportunity: {
    submitted: { draft: rule([A]), rejected: rule([A], { reason: true }) },
    draft: { open: rule([A]), closed: rule([A]) },
    open: { paused: rule([A, S]), filled: rule([A]), closed: rule([A]) },
    paused: { open: rule([A]), filled: rule([A]), closed: rule([A]) },
    filled: { open: rule([A]), closed: rule([A]) },
    rejected: {},
    closed: {},
  },
  application: {
    applied: {
      shortlisted: rule([A]),
      rejected: rule([A]),
      withdrawn: rule([C, A], { reasonFor: [A] }),
    },
    shortlisted: {
      // Spec 0008: YZI interviews directly until the employer features exist.
      interviewing: rule([A]),
      submitted_to_employer: rule([A]),
      rejected: rule([A]),
      withdrawn: rule([C, A], { reasonFor: [A] }),
    },
    submitted_to_employer: {
      interviewing: rule([A]),
      selected: rule([A]),
      rejected: rule([A]),
      withdrawn: rule([C, A], { reasonFor: [A] }),
    },
    interviewing: {
      selected: rule([A]),
      rejected: rule([A]),
      withdrawn: rule([C, A], { reasonFor: [A] }),
    },
    selected: { withdrawn: rule([C, A], { guard: 'no_active_engagement' }) },
    // Final for people. Only AC-5 reopens one: a candidate applying onto a hidden row they never saw,
    // moved by the system on their behalf (a hidden `shortlisted` row simply stays `shortlisted`).
    rejected: { applied: rule([S], { guard: 'hidden_row' }) },
    withdrawn: { applied: rule([S], { guard: 'hidden_row' }) },
  },
  engagement: {
    assigned: { accepted: rule([A]), cancelled: rule([A], { reason: true }) },
    accepted: { in_progress: rule([A]), cancelled: rule([A], { reason: true }) },
    in_progress: { completed: rule([A]), cancelled: rule([A], { reason: true }) },
    completed: {},
    cancelled: {},
  },
  // Separate from the engagement status, admin only.
  payment: {
    not_due: { due: rule([A]), waived: rule([A]) },
    due: { paid: rule([A]), disputed: rule([A]), waived: rule([A]) },
    disputed: { paid: rule([A]), due: rule([A]), waived: rule([A]) },
    paid: { disputed: rule([A], { reason: true }) },
    waived: {},
  },
  assessment_attempt: {
    started: { scored: rule([S]), failed: rule([S]) },
    scored: {},
    failed: {},
  },
}

/** Every status value per entity, so an override can only name a real status. */
export const STATUSES = Object.fromEntries(
  Object.entries(TRANSITIONS).map(([entity, map]) => [
    entity,
    new Set([...Object.keys(map), ...Object.values(map).flatMap((tos) => Object.keys(tos))]),
  ]),
)

const ok = { ok: true }
const fail = (error) => ({ ok: false, error })
const hasReason = (reason) => typeof reason === 'string' && reason.trim().length > 0

/**
 * May a record of `entity` be created in `status` by `actorKind`?
 * context: { employerApproval, origin, applicationStatus }
 */
export function checkCreate(entity, status, actorKind, context = {}) {
  switch (entity) {
    case 'employer':
      return status === 'pending' && (actorKind === E || actorKind === A) ? ok : fail('invalid_transition')
    case 'opportunity':
      if (status === 'draft' && actorKind === A) return ok
      // Spec 0007 call 3: HR and admins create jobs `open` and hidden (visible = false); the employer
      // must be approved, as for every move to `open`.
      if (status === 'open' && actorKind === A && context.employerApproval === 'approved') return ok
      if (status === 'submitted' && actorKind === E && context.employerApproval === 'approved') return ok
      return fail('invalid_transition')
    case 'application':
      if (status === 'applied' && actorKind === C && context.origin === 'applied') return ok
      if (status === 'shortlisted' && actorKind === A && context.origin === 'admin_suggested') return ok
      if (
        status === 'shortlisted' &&
        actorKind === E &&
        context.origin === 'employer_requested' &&
        context.employerApproval === 'approved'
      ) {
        return ok
      }
      return fail('invalid_transition')
    case 'engagement':
      // Safety rule 2: no override reaches past this.
      return status === 'assigned' && actorKind === A && context.applicationStatus === 'selected'
        ? ok
        : fail('invalid_transition')
    case 'assessment_attempt':
      return status === 'started' ? ok : fail('invalid_transition')
    default:
      return fail('invalid_transition')
  }
}

/**
 * May `actorKind` move a record of `entity` from `from` to `to`?
 * context: { employerApproval, hasActiveEngagement, hiddenRow, reason, override }
 * Returns { ok: true, overridden?: true } or { ok: false, error: 'invalid_transition' | 'reason_required' }.
 */
export function checkTransition(entity, from, to, actorKind, context = {}) {
  const map = TRANSITIONS[entity]
  if (!map || !STATUSES[entity].has(from) || !STATUSES[entity].has(to) || from === to) {
    return fail('invalid_transition')
  }

  // Safety rule 1, checked before anything else so an override can never skip it.
  if (entity === 'opportunity' && to === 'open' && context.employerApproval !== 'approved') {
    return fail('invalid_transition')
  }

  const r = map[from]?.[to]
  if (r && r.actors.includes(actorKind) && guardHolds(r.guard, context)) {
    const needsReason = r.reason || (r.reasonFor ?? []).includes(actorKind)
    if (needsReason && !hasReason(context.reason)) return fail('reason_required')
    return ok
  }

  // An admin may force a move the map refuses, with a reason (AC-9).
  if (context.override && actorKind === A) {
    if (!hasReason(context.reason)) return fail('reason_required')
    return { ok: true, overridden: true }
  }
  return fail('invalid_transition')
}

function guardHolds(guard, context) {
  switch (guard) {
    case undefined:
      return true
    case 'no_active_engagement':
      return !context.hasActiveEngagement
    case 'hidden_row':
      return Boolean(context.hiddenRow)
    default:
      return false
  }
}
