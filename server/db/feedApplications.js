// Applying, with a CV, for a job on the YZI Works list that comes from a partner's board (spec 0019). The CV is a File row of kind
// `resume` (so the erasure job already removes it), kept apart from the profile résumé: no profile is needed to apply.
import { createHash, randomUUID } from 'node:crypto'
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { applyAllowed, withoutBoardName } from '../../netlify/lib/marketplace/feedJobs/normalize.js'
import { CONFIDENTIAL_EMPLOYER, feedJobOut } from './feedJobs.js'
import { actorOf, logCreate, logView } from './activity.js'
import { cleanFileName, RESUME_MAX_BYTES } from './resumes.js'
import { MarketplaceError, forbidden, notFound, unprocessable } from './errors.js'
import { inTransaction } from './shared.js'

const isPdf = (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-'
const UUID = /^[0-9a-fA-F-]{36}$/

/** Apply with a CV. Once per person per job. → { applied: true } (or { applied: true, already: true } when they had) */
export async function applyToFeedJob(prisma, viewer, jobId, { buffer, fileName, storage, now = new Date() }) {
  if (!viewer?.userId) throw forbidden()
  if (!UUID.test(String(jobId))) throw notFound()
  const job = await prisma.feedJob.findFirst({ where: { id: String(jobId), active: true } })
  if (!job) throw notFound()
  if (!applyAllowed(job.source)) throw new MarketplaceError(422, { error: 'not_applicable', message: 'You apply for this job on its own page.' })
  const user = await prisma.user.findUnique({ where: { id: viewer.userId }, select: { id: true, erasedAt: true, erasureRequestedAt: true } })
  if (!user || user.erasedAt) throw notFound()
  if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
  const had = await prisma.feedJobApplication.findUnique({ where: { userId_feedJobId: { userId: user.id, feedJobId: job.id } } })
  if (had) return { applied: true, already: true }
  if (buffer.length > RESUME_MAX_BYTES) throw new MarketplaceError(413, { error: 'too_large' })
  if (!isPdf(buffer)) throw new MarketplaceError(415, { error: 'not_pdf' })

  const key = `marketplace/feed-applications/${user.id}/${randomUUID()}.pdf`
  await storage.put(key, buffer, 'application/pdf')
  try {
    await inTransaction(prisma, async (tx) => {
      const file = await tx.file.create({
        data: { bucket: storage.bucket, r2Key: key, kind: 'resume', contentType: 'application/pdf', sizeBytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex'), uploadedById: user.id, originalName: cleanFileName(fileName) },
      })
      const row = await tx.feedJobApplication.create({ data: { userId: user.id, feedJobId: job.id, jobTitle: job.title.slice(0, 200), resumeFileId: file.id, consentedAt: now } })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'feed_job_application', entityId: row.id })
    })
  } catch (err) {
    await storage.remove(key).catch(() => {})
    throw err
  }
  return { applied: true }
}

/** The ids of the jobs this person has applied for. */
export async function appliedFeedJobIds(prisma, userId) {
  const rows = await prisma.feedJobApplication.findMany({ where: { userId, feedJobId: { not: null } }, select: { feedJobId: true } })
  return rows.map((r) => r.feedJobId)
}

/** The person's own applications for the Dashboard, newest first. Only YZI listed jobs take an application here, so the company is
 *  always Confidential Employer and the title is shown without the board's name (the stored title is the raw one). A job that has gone
 *  (expired or purged) still shows, as no longer listed. */
export async function listMyFeedApplications(prisma, userId, { limit = 100 } = {}) {
  const rows = await prisma.feedJobApplication.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(Number(limit) || 100, 1), 200),
    include: { feedJob: true },
  })
  return rows.map((r) => {
    const job = r.feedJob ? feedJobOut(r.feedJob) : null
    return {
      id: r.id,
      jobId: r.feedJob?.active ? r.feedJob.id : null,
      title: job?.title ?? withoutBoardName(r.jobTitle),
      company: CONFIDENTIAL_EMPLOYER,
      listed: Boolean(r.feedJob?.active),
      appliedAt: r.createdAt.toISOString(),
    }
  })
}

/** For HR: every application, newest first, with the contact details (the CV is a separate, logged download). */
export async function listFeedApplicationsForHr(prisma, viewer, { limit = 100 } = {}) {
  if (!canManageJobs(viewer)) throw forbidden()
  const rows = await prisma.feedJobApplication.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(Number(limit) || 100, 1), 200),
    include: { user: { select: { name: true, email: true, phone: true } }, resumeFile: { select: { deletedAt: true, originalName: true } } },
  })
  return rows.map((r) => ({
    id: r.id,
    jobTitle: r.jobTitle,
    appliedAt: r.createdAt.toISOString(),
    name: r.user.name || r.user.email.split('@')[0],
    email: r.user.email,
    phone: r.user.phone ?? null,
    hasCv: !r.resumeFile.deletedAt,
  }))
}

/** For HR: the CV of one application. The view is logged before any byte is read. */
export async function getFeedApplicationCv(prisma, viewer, id, { storage }) {
  if (!canManageJobs(viewer)) throw forbidden()
  if (!UUID.test(String(id))) throw notFound()
  const app = await prisma.feedJobApplication.findUnique({ where: { id: String(id) }, include: { resumeFile: true, user: { select: { name: true, erasedAt: true, erasureRequestedAt: true } } } })
  if (!app || app.resumeFile.deletedAt || app.user.erasedAt || app.user.erasureRequestedAt) throw notFound()
  await logView(prisma, { actor: actorOf(viewer), entityType: 'feed_job_application', entityId: app.id, field: 'resume' })
  const first = String(app.user.name ?? '').trim().split(/\s+/)[0]?.replace(/[^A-Za-z0-9]/g, '') || 'Candidate'
  return { body: await storage.get(app.resumeFile.r2Key), fileName: `CV-${first}.pdf` }
}
