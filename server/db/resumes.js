// Résumés on candidate profiles (spec 0008, AC-12, AC-19). One live PDF per profile, stored in R2;
// the database holds only its key, size, hash and, while the file is live, the name the person picked. Order on upload: put the new object, then point the
// profile at it in one transaction, then delete the old object (a failed delete is logged, not shown).
import { createHash, randomUUID } from 'node:crypto'
import { canManageJobs } from '../../netlify/lib/marketplace/projections.js'
import { currentProfileConsent } from '../../netlify/lib/marketplace/profileRules.js'
import { actorOf, logChanges, logCreate, logView } from './activity.js'
import { MarketplaceError, forbidden, notFound, unprocessable } from './errors.js'
import { inTransaction } from './shared.js'

export const RESUME_MAX_BYTES = 5 * 1024 * 1024
const isPdf = (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-'
const keyFor = (userId, fileId) => `marketplace/resumes/${userId}/${fileId}.pdf`
const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0]?.replace(/[^A-Za-z0-9]/g, '') || 'Candidate'

async function ownProfile(prisma, viewer) {
  if (!viewer?.userId) throw forbidden()
  const user = await prisma.user.findUnique({
    where: { id: viewer.userId },
    include: { consents: { where: { withdrawnAt: null } }, candidateProfile: { include: { resumeFile: true } } },
  })
  if (!user || user.erasedAt) throw notFound()
  return user
}

/** The picked file's name, safe to store and show: no path, no control or text direction characters. */
export function cleanFileName(value) {
  const base = String(value ?? '').split(/[\\/]/).pop().replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
  const chars = Array.from(base)
  if (!chars.length) return null
  return chars.length <= 120 ? base : `${chars.slice(0, 115).join('')}….pdf`
}

/** Store a new résumé for the viewer (AC-12). → { sizeBytes, uploadedAt, fileName } */
export async function uploadResume(prisma, viewer, { buffer, fileName, storage, log = console.error }) {
  const user = await ownProfile(prisma, viewer)
  if (!user.candidateProfile) throw new MarketplaceError(422, { error: 'profile_required', missing: [] })
  if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
  if (!currentProfileConsent(user.consents)) throw unprocessable('consent_required')
  if (buffer.length > RESUME_MAX_BYTES) throw new MarketplaceError(413, { error: 'too_large' })
  if (!isPdf(buffer)) throw new MarketplaceError(415, { error: 'not_pdf' })

  const fileId = randomUUID()
  const key = keyFor(user.id, fileId)
  await storage.put(key, buffer, 'application/pdf')
  const old = user.candidateProfile.resumeFile && !user.candidateProfile.resumeFile.deletedAt ? user.candidateProfile.resumeFile : null
  let file
  try {
    file = await inTransaction(prisma, async (tx) => {
      const row = await tx.file.create({
        data: { bucket: storage.bucket, r2Key: key, kind: 'resume', contentType: 'application/pdf', sizeBytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex'), uploadedById: user.id, originalName: cleanFileName(fileName) },
      })
      await logCreate(tx, { actor: actorOf(viewer), entityType: 'file', entityId: row.id })
      const before = user.candidateProfile
      await tx.candidateProfile.update({ where: { id: before.id }, data: { resumeFileId: row.id, version: { increment: 1 } } })
      await logChanges(tx, { actor: actorOf(viewer), entityType: 'candidate_profile', entityId: before.id, before: { resumeFileId: before.resumeFileId }, after: { resumeFileId: row.id } })
      if (old) {
        const gone = await tx.file.update({ where: { id: old.id }, data: { deletedAt: new Date(), originalName: null } })
        await logChanges(tx, { actor: actorOf(viewer), entityType: 'file', entityId: old.id, before: old, after: gone })
      }
      return row
    })
  } catch (err) {
    await storage.remove(key).catch(() => {})
    throw err
  }
  if (old) await storage.remove(old.r2Key).catch((err) => log(`[marketplace] old résumé not deleted: ${err?.message ?? err}`))
  return { sizeBytes: file.sizeBytes, uploadedAt: file.createdAt, fileName: file.originalName }
}

/** Remove the viewer's résumé. */
export async function removeResume(prisma, viewer, { storage, log = console.error }) {
  const user = await ownProfile(prisma, viewer)
  const file = user.candidateProfile?.resumeFile
  if (!file || file.deletedAt) throw notFound()
  await inTransaction(prisma, async (tx) => {
    await tx.candidateProfile.update({ where: { id: user.candidateProfile.id }, data: { resumeFileId: null, version: { increment: 1 } } })
    const gone = await tx.file.update({ where: { id: file.id }, data: { deletedAt: new Date(), originalName: null } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'file', entityId: file.id, before: file, after: gone })
  })
  await storage.remove(file.r2Key).catch((err) => log(`[marketplace] removed résumé not deleted from storage: ${err?.message ?? err}`))
}

/** The viewer's own résumé bytes. → { body, fileName } */
export async function getOwnResume(prisma, viewer, { storage }) {
  const user = await ownProfile(prisma, viewer)
  const file = user.candidateProfile?.resumeFile
  if (!file || file.deletedAt) throw notFound()
  return { body: await storage.get(file.r2Key), fileName: `Resume-${firstName(user.name)}.pdf` }
}

/**
 * An applicant's résumé for HR (AC-12, AC-19): only through an application the candidate made, only
 * while their current profile consent stands and no erasure is pending. The view is logged before
 * any byte is read; a failed log write sends nothing.
 */
export async function getApplicantResume(prisma, viewer, applicationId, { storage }) {
  if (!canManageJobs(viewer)) throw forbidden()
  const app = await prisma.application.findUnique({
    where: { id: String(applicationId) },
    include: { candidateProfile: { include: { resumeFile: true, user: { include: { consents: { where: { withdrawnAt: null } } } } } } },
  })
  const profile = app?.candidateProfile
  const user = profile?.user
  const file = profile?.resumeFile
  if (!app || !app.candidateAppliedAt || !file || file.deletedAt || !user || user.erasureRequestedAt || user.erasedAt || !currentProfileConsent(user.consents)) {
    throw notFound()
  }
  await logView(prisma, { actor: actorOf(viewer), entityType: 'application', entityId: app.id, field: 'resume' })
  return { body: await storage.get(file.r2Key), fileName: `Resume-${firstName(user.name)}.pdf` }
}

/** For the erasure job (spec 0006 slice 2): delete every résumé object of a user and mark the rows. */
export async function deleteResumeForUser(prisma, userId, { storage, log = console.error }) {
  const files = await prisma.file.findMany({ where: { uploadedById: String(userId), kind: 'resume', deletedAt: null } })
  for (const f of files) {
    await storage.remove(f.r2Key).catch((err) => log(`[marketplace] erasure: résumé not deleted: ${err?.message ?? err}`))
    await prisma.file.update({ where: { id: f.id }, data: { deletedAt: new Date(), originalName: null } })
  }
  return files.length
}
