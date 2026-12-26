// HR job management (spec 0007, YW-1 and YW-2). The server refuses all of these without HR rights.
import { mpFetch } from './marketplaceApi'

const HR_JOBS = '/api/marketplace/hr/jobs'

export function listHrJobs({ cursor, q, visible, active, masked, status, staleDrafts, pastApplyBy } = {}) {
  const p = new URLSearchParams()
  if (cursor) p.set('cursor', cursor)
  if (q) p.set('q', q)
  if (status) p.set('status', status)
  if (staleDrafts) p.set('staleDrafts', '1')
  if (pastApplyBy) p.set('pastApplyBy', '1')
  for (const [k, v] of Object.entries({ visible, active, masked })) if (v === true || v === false) p.set(k, String(v))
  const qs = p.toString()
  return mpFetch(qs ? `${HR_JOBS}?${qs}` : HR_JOBS)
}

export function getHrJob(ref) {
  return mpFetch(`${HR_JOBS}/${Number(ref)}`)
}

export function createHrJob(body) {
  return mpFetch(HR_JOBS, { method: 'POST', json: body })
}

/** body must carry the `version` read last (AC-10). */
export function updateHrJob(ref, body) {
  return mpFetch(`${HR_JOBS}/${Number(ref)}`, { method: 'PATCH', json: body })
}

export function listApplicants(ref, { cursor } = {}) {
  return mpFetch(`${HR_JOBS}/${Number(ref)}/applications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
}

/** Upload CSV text (an .xlsx is turned into CSV in the browser first). `fileName` is the original name. */
export function importJobsCsv({ csvBytes, fileName }) {
  const name = encodeURIComponent(fileName)
  return mpFetch(`${'/api/marketplace/hr/jobs/import'}?name=${name}`, { method: 'POST', raw: csvBytes })
}

export function listImports({ cursor } = {}) {
  return mpFetch(`${'/api/marketplace/hr/imports'}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
}

export function getImport(id) {
  return mpFetch(`/api/marketplace/hr/imports/${encodeURIComponent(id)}`)
}

/** A plain link the browser downloads (same site cookie). */
export const importErrorsUrl = (id) => `/api/marketplace/hr/imports/${encodeURIComponent(id)}/errors.csv`

export function listTags(kind, q = '') {
  return mpFetch(`${'/api/marketplace/hr/tags'}?kind=${encodeURIComponent(kind)}${q ? `&q=${encodeURIComponent(q)}` : ''}`)
}

export function listTeam() {
  return mpFetch('/api/marketplace/hr/team')
}

export function grantTeamRole({ email, role }) {
  return mpFetch('/api/marketplace/hr/team', { method: 'POST', json: { email, role } })
}

export function revokeTeamRole(userId) {
  return mpFetch(`/api/marketplace/hr/team/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

/** Move an applicant (spec 0008 AC-18). body: { version, status, reason? } */
export function setApplicationStatus(applicationId, body) {
  return mpFetch(`/api/marketplace/hr/applications/${encodeURIComponent(applicationId)}`, { method: 'PATCH', json: body })
}

/** The applicant's résumé (spec 0008 AC-12), downloaded by the browser; each download is logged. */
export const applicantResumeUrl = (applicationId) => `/api/marketplace/hr/applications/${encodeURIComponent(applicationId)}/resume`

// Spec 0009: requirement intake and job management ------------------------------------------------

/** Read a JD with AI: a File, or pasted text. → { fileId, fileName, draft, matches, employerMatch, notes, aiOk } */
export function draftFromJd({ file, text }) {
  if (typeof text === 'string') return mpFetch('/api/marketplace/hr/intake/draft', { method: 'POST', raw: text, rawType: 'text/plain; charset=utf-8' })
  return mpFetchWithHeaders('/api/marketplace/hr/intake/draft', file, { 'X-File-Name': encodeURIComponent(file.name) })
}

/** mpFetch with one extra header, for the raw file upload. */
async function mpFetchWithHeaders(path, body, extra) {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'X-YZI-Client': 'web', 'Content-Type': 'application/octet-stream', ...extra }, body, credentials: 'same-origin', cache: 'no-store' })
    const data = res.headers.get('content-type')?.includes('application/json') ? await res.json().catch(() => null) : null
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 0, data: { error: 'network', message: "We couldn't reach the server. Check your connection and try again." } }
  }
}

export const jdFileUrl = (fileId) => `/api/marketplace/hr/intake/files/${encodeURIComponent(fileId)}`

export function searchEmployers(q) {
  return mpFetch(`/api/marketplace/hr/employers?q=${encodeURIComponent(q)}`)
}

/** body: { version, to, reason? } */
export function changeJobStatus(ref, body) {
  return mpFetch(`/api/marketplace/hr/jobs/${Number(ref)}/status`, { method: 'POST', json: body })
}

export function jobHistory(ref, { cursor } = {}) {
  return mpFetch(`/api/marketplace/hr/jobs/${Number(ref)}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
}

/** query: an address query string (status, ref, from, to, q, stale, cursor). */
export function listAllApplications(query = '') {
  return mpFetch(`/api/marketplace/hr/applications${query ? `?${query}` : ''}`)
}

export function getApplication(applicationId) {
  return mpFetch(`/api/marketplace/hr/applications/${encodeURIComponent(applicationId)}`)
}

export function getAttention() {
  return mpFetch('/api/marketplace/hr/attention')
}

/** Admins and owners: any move the application map allows, including Sent to business and Selected. */
export function adminMoveApplication(applicationId, body) {
  return mpFetch(`/api/marketplace/hr/applications/${encodeURIComponent(applicationId)}/status`, { method: 'POST', json: body })
}

// The HR Lists screen (spec 0011, skills and cities).
export function listSkillEntries({ q, view, cursor } = {}) {
  const p = new URLSearchParams({ kind: 'skill' })
  if (q) p.set('q', q)
  if (view && view !== 'all') p.set('view', view)
  if (cursor) p.set('cursor', cursor)
  return mpFetch(`/api/marketplace/hr/lists?${p}`)
}

export function listCityEntries({ q, state, view, cursor } = {}) {
  const p = new URLSearchParams({ kind: 'city' })
  if (q) p.set('q', q)
  if (state) p.set('state', state)
  if (view && view !== 'all') p.set('view', view)
  if (cursor) p.set('cursor', cursor)
  return mpFetch(`/api/marketplace/hr/lists?${p}`)
}

export function createCityEntry({ label, state }) {
  return mpFetch('/api/marketplace/hr/lists/cities', { method: 'POST', json: { label, state } })
}

/** One change at a time: { label }, { active }, { approved: true }, or { state } (cities with no state). */
export function changeSkillEntry(id, change) {
  return mpFetch(`/api/marketplace/hr/lists/${encodeURIComponent(id)}`, { method: 'PATCH', json: change })
}

export function mergeSkillEntry(id, intoId) {
  return mpFetch(`/api/marketplace/hr/lists/${encodeURIComponent(id)}/merge`, { method: 'POST', json: { intoId } })
}
