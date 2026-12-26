// The ONLY place the resume step talks to the backend: upload to R2, then the
// resume check, which ALSO generates the 3 offers (netlify/lib/seraOffers —
// one read of the resume, offers ready before screening ends).
// Contract: docs/sera-interview-contract.md ("Resume + offers").
import { uploadResumeToR2 } from '../utils/seraUpload'
import { isMockMode } from './seraAuthService'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// → { ok: true, resume: { objectKey, highlight, field }, offers: [3, or 1 for a Practice] }
//   | { ok: false, rejected: true, error }  — not a resume: ask for another file
//   | { ok: false, rejected: false, error } — our side failed: don't blame the file
export async function prepareResume(file, sessionId = null, practice = false) {
  if (import.meta.env.DEV && isMockMode()) {
    // DEV ONLY — the real offers module on the sample resume. A file name
    // containing "bad" simulates a rejected resume.
    await wait(900)
    if (/bad/i.test(file.name)) return { ok: false, rejected: true, error: "That doesn't look like a resume — please try another file." }
    const { mockPreparedResume } = await import('./seraMockReport')
    return { ok: true, ...(await mockPreparedResume(file.name)) }
  }

  const uploaded = await uploadResumeToR2(file)
  let data
  let httpOk = false
  try {
    const res = await fetch('/.netlify/functions/sera-extract-resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ objectKey: uploaded.objectKey, sessionId }),
    })
    httpOk = res.ok
    data = await res.json()
  } catch {
    data = null
  }

  if (!httpOk || !data) {
    return { ok: false, rejected: false, error: data?.error || 'Something went wrong reading your resume — please try again in a moment.' }
  }
  if (!data.valid) return { ok: false, rejected: true, error: data.reason || "That doesn't look like a resume — please try another file." }
  // TODO(backend): sera-extract-resume must return `offers` (generateOffers).
  if (!Array.isArray(data.offers) || data.offers.length !== (practice ? 1 : 3)) {
    return { ok: false, rejected: false, error: "We couldn't prepare your offers — please try again in a moment." }
  }
  return {
    ok: true,
    resume: { objectKey: uploaded.objectKey, highlight: data.highlight ?? '', field: data.field ?? '' },
    offers: data.offers,
  }
}
