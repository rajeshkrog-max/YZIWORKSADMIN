// Quick assessments (spec 0006 AC-19, spec 0012). One AI call per attempt. The attempt row is written
// and counted before the model is asked, so a double click or a retry cannot pass the limit.
import { QUESTION_SETS, ASSESSMENT_LIMITS, assessmentPrompt, finalResult, publicItems, readAnswers, schemaFor } from '../../netlify/lib/marketplace/assessment.js'
import { currentProfileConsent } from '../../netlify/lib/marketplace/profileRules.js'
import { isAdminViewer, projectAssessment } from '../../netlify/lib/marketplace/projections.js'
import { SYSTEM_ACTOR, actorOf, logChanges, logCreate, logView } from './activity.js'
import { MarketplaceError, conflictNamed, forbidden, invalid, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { inTransaction } from './shared.js'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
const STALE_AFTER = 10 * MINUTE

const limit = (error, message, extra = {}) => new MarketplaceError(429, { error, message, ...extra })

/** Who the attempt belongs to. A candidate needs the profile consent; an employer needs approval. */
async function subjectFor(db, viewer, kind) {
  if (!viewer?.userId) throw forbidden()
  if (!QUESTION_SETS[kind]) throw invalid('kind')
  const user = await db.user.findUnique({ where: { id: viewer.userId }, include: { consents: { where: { withdrawnAt: null } } } })
  if (!user || user.erasedAt) throw notFound()
  if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
  if (kind === 'employer') {
    const employerId = viewer.approvedEmployerIds?.[0]
    if (!employerId) throw unprocessable('employer_not_approved')
    return { employerId }
  }
  if (!currentProfileConsent(user.consents)) throw unprocessable('consent_required')
  return { employerId: null }
}

const windowStart = () => new Date(Date.now() - ASSESSMENT_LIMITS.windowDays * DAY)

async function usage(db, userId, kind) {
  const scored = await db.assessmentAttempt.findMany({
    where: { userId, kind, status: 'scored', createdAt: { gte: windowStart() } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  })
  const used = scored.length
  const left = Math.max(ASSESSMENT_LIMITS.scored - used, 0)
  // The oldest scored attempt in the window is the first to fall out of it.
  const nextAt = left ? null : new Date(scored[used - ASSESSMENT_LIMITS.scored].createdAt.getTime() + ASSESSMENT_LIMITS.windowDays * DAY).toISOString()
  const returnsAt = used ? new Date(scored[0].createdAt.getTime() + ASSESSMENT_LIMITS.windowDays * DAY).toISOString() : null
  return { used, left, max: ASSESSMENT_LIMITS.scored, windowDays: ASSESSMENT_LIMITS.windowDays, nextAt, returnsAt }
}

const out = (row, viewer) => {
  const a = projectAssessment(row, viewer)
  return a ? { id: a.id, kind: a.kind, status: a.status, score: a.score, tips: a.tips ? a.tips.split('\n') : [], questions: a.questions, answers: a.answers, createdAt: a.createdAt } : null
}

/** The page's data: the questions, how many tries are left, and past scored attempts. */
export async function getOwnAssessments(prisma, viewer, kind) {
  await subjectFor(prisma, viewer, kind)
  const set = QUESTION_SETS[kind]
  const rows = await prisma.assessmentAttempt.findMany({ where: { userId: viewer.userId, kind, status: 'scored' }, orderBy: { createdAt: 'desc' }, take: 20 })
  return {
    kind,
    title: set.title,
    intro: set.intro,
    questions: set.questions,
    items: publicItems(kind),
    usage: await usage(prisma, viewer.userId, kind),
    attempts: rows.map((r) => out(r, viewer)),
  }
}

async function start(prisma, viewer, kind, answers) {
  const { employerId } = await subjectFor(prisma, viewer, kind)
  const set = QUESTION_SETS[kind]
  try {
    return await inTransaction(prisma, async (tx) => {
      // A run that died (restart, timeout) must not block the person for ever.
      await tx.assessmentAttempt.updateMany({
        where: { userId: viewer.userId, kind, status: 'started', createdAt: { lt: new Date(Date.now() - STALE_AFTER) } },
        data: { status: 'failed' },
      })
      if (await tx.assessmentAttempt.findFirst({ where: { userId: viewer.userId, kind, status: 'started' }, select: { id: true } })) {
        throw conflictNamed('attempt_in_progress')
      }
      const mine = await usage(tx, viewer.userId, kind)
      if (!mine.left) throw limit('attempt_limit', `You have used all ${mine.max} tries for now.`, { nextAt: mine.nextAt })
      const dayAgo = new Date(Date.now() - DAY)
      if ((await tx.assessmentAttempt.count({ where: { userId: viewer.userId, createdAt: { gte: dayAgo } } })) >= ASSESSMENT_LIMITS.startsPerDay) {
        throw limit('daily_limit', 'You have tried many times today. Please come back tomorrow.')
      }
      if ((await tx.assessmentAttempt.count({ where: { createdAt: { gte: dayAgo } } })) >= ASSESSMENT_LIMITS.sitePerDay) {
        throw limit('busy', 'The assessment is very busy today. Please try again tomorrow.')
      }
      const row = await tx.assessmentAttempt.create({
        data: { userId: viewer.userId, kind, employerId, questionSetVersion: set.version, questions: set.questions, answers },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'assessment_attempt', entityId: row.id })
      return row
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw conflictNamed('attempt_in_progress')
    throw err
  }
}

async function finish(prisma, row, data) {
  return inTransaction(prisma, async (tx) => {
    // Only a run still marked started can be finished (a stale one may already be failed).
    const { count } = await tx.assessmentAttempt.updateMany({ where: { id: row.id, status: 'started' }, data })
    if (!count) return null
    const after = await tx.assessmentAttempt.findUnique({ where: { id: row.id } })
    await logChanges(tx, { actor: SYSTEM_ACTOR, entityType: 'assessment_attempt', entityId: row.id, before: row, after, action: 'status_changed', statusField: 'status' })
    return after
  })
}

const AI_FAILED = () => new MarketplaceError(502, { error: 'ai_failed', message: "We couldn't score your answers just now. This did not use up a try. Please send them again." })

/** Answer all the questions in one go. → the scored attempt, with how many tries are left. */
export async function takeAssessment(prisma, viewer, { kind, answers }, { llmCall, log = console.error } = {}) {
  const parsed = readAnswers(kind, answers)
  if (!parsed.ok) throw parsed.message ? new MarketplaceError(422, { error: 'invalid', field: parsed.field, message: parsed.message }) : invalid(parsed.field)
  const row = await start(prisma, viewer, kind, parsed.value)

  let result = null
  try {
    result = finalResult(kind, parsed.value, await llmCall({ prompt: assessmentPrompt(kind, row.questions, parsed.value), schema: schemaFor(kind) }))
  } catch (err) {
    log(`[marketplace] assessment scoring failed: ${err?.status ?? err?.name ?? 'error'}`) // never the answers
  }
  if (!result) {
    await finish(prisma, row, { status: 'failed' })
    throw AI_FAILED()
  }
  const scored = await finish(prisma, row, { status: 'scored', score: result.score, tips: result.tips.join('\n'), scoredAt: new Date() })
  if (!scored) throw AI_FAILED()
  return { attempt: out(scored, viewer), usage: await usage(prisma, viewer.userId, kind) }
}

/**
 * Admins reading someone's answers (spec 0006 AC-15): the view is logged first, and if that write
 * fails nothing is shown.
 */
export async function getAttemptsForAdmin(prisma, viewer, userId) {
  if (!isAdminViewer(viewer)) throw forbidden()
  const rows = await prisma.assessmentAttempt.findMany({ where: { userId: String(userId), status: 'scored' }, orderBy: { createdAt: 'desc' }, take: 20 })
  if (rows.length) await logView(prisma, { actor: actorOf(viewer), entityType: 'assessment_attempt', entityId: rows[0].id, field: 'assessment_answers' })
  return rows.map((r) => out(r, viewer))
}

/** The latest candidate score per user id, for lists. Scores only, never answers. */
export async function latestScores(prisma, userIds) {
  if (!userIds.length) return new Map()
  const rows = await prisma.assessmentAttempt.findMany({
    where: { userId: { in: userIds }, kind: 'candidate', status: 'scored' },
    orderBy: { createdAt: 'desc' },
    select: { userId: true, score: true },
  })
  const scores = new Map()
  for (const r of rows) if (!scores.has(r.userId)) scores.set(r.userId, r.score)
  return scores
}
