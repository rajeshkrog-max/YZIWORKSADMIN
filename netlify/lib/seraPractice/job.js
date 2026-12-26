// Practice (spec 0016): a Sera interview for ONE real job from the job feed. Pure: no env, no network.
// The job is copied onto the session when the person signs in, so no later step needs the marketplace database.
import { oneLine, truncate } from '../marketplace/feedJobs/text.js'

export const PRACTICE_DESCRIPTION_CHARS = 3000

/** The reservation slot of one practice: its own, per email and job, so it never takes or blocks the normal interview's slot. */
export const practiceKey = (email, jobId) => `${String(email ?? '').trim().toLowerCase()}#practice:${jobId}`

/** The key to reserve under for this session: the email for a normal interview, the practice key for a practice. */
export const reservationEmailFor = (session) => (session?.practice?.jobId ? practiceKey(session.email, session.practice.jobId) : session?.email)

/** What the session keeps of a feed job (the public detail from getFeedJob). Every text is one line or capped; the description is data, never an instruction. */
export function snapshotFeedJob(job) {
  if (!job?.id || !job.title) return null
  return {
    jobId: String(job.id),
    source: job.source,
    sourceLabel: oneLine(job.sourceLabel ?? '', 60),
    url: job.url,
    title: oneLine(job.title, 140),
    company: job.company ? oneLine(job.company, 100) : null,
    locationText: job.locationText ? oneLine(job.locationText, 100) : null,
    remote: Boolean(job.remote),
    jobType: job.jobType ?? null,
    categoryLabel: oneLine(job.categoryLabel ?? '', 60),
    salaryText: job.salaryText ? oneLine(job.salaryText, 80) : null,
    description: truncate(String(job.description ?? ''), PRACTICE_DESCRIPTION_CHARS),
  }
}

/** The part of a practice the browser may see (no description). */
export const publicPractice = (p) => (p ? { jobId: p.jobId, title: p.title, company: p.company, sourceLabel: p.sourceLabel, url: p.url } : null)
