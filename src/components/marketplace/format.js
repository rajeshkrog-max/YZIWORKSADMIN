// Words and numbers for job pages (spec 0007). Browser only.

export const EXPIRED_LABEL = 'Oops, you just missed this opportunity.'

const WORK_MODES = { on_site: 'On site', remote: 'Remote', hybrid: 'Hybrid', any: 'Any' }
export const workModeLabel = (m) => WORK_MODES[m] ?? ''

/** Location line for a feed job without repeating "Remote" when the source text already says it. */
export function feedLocationLabel(job) {
  const location = job?.locationText?.trim() || ''
  if (!job?.remote) return location
  if (!location) return 'Remote'
  if (/\b(remote|work from home|wfh)\b/i.test(location)) return location
  return `${location} · Remote`
}

const UNIT_WORDS = { hour: 'hour', day: 'day', week: 'week', month: 'month', year: 'year', project: 'project', task: 'task', shift: 'shift' }

const rupees = (paise) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`

/** "₹18,000 to ₹22,000 a month", or "" when pay is not shown. */
export function formatPay(pay) {
  if (!pay || (pay.minPaise == null && pay.maxPaise == null)) return ''
  const unit = pay.unit ? ` a ${UNIT_WORDS[pay.unit] ?? pay.unit}` : ''
  if (pay.minPaise != null && pay.maxPaise != null && pay.minPaise !== pay.maxPaise) return `${rupees(pay.minPaise)} to ${rupees(pay.maxPaise)}${unit}`
  return `${rupees(pay.minPaise ?? pay.maxPaise)}${unit}`
}

/** "31 Dec 2026" from "2026-12-31". */
export function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export const jobPath = (job) => `/work/${job.ref}-${job.slug}`

const DAY = 86400000
const todayUtc = () => {
  const now = new Date()
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
}

/** "Posted today", "Posted 3 days ago", "Posted 12 Nov 2026" from an ISO time. */
export function postedLabel(iso) {
  if (!iso) return ''
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  const days = Math.floor((todayUtc() - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / DAY)
  if (days <= 0) return 'Posted today'
  if (days === 1) return 'Posted yesterday'
  if (days < 30) return `Posted ${days} days ago`
  return `Posted ${formatDate(iso)}`
}

/** Days left to apply (0 = today is the last day), or null when there is no date. */
export function daysLeft(applyBy) {
  if (!applyBy) return null
  const d = new Date(`${String(applyBy).slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  return Math.round((d.getTime() - todayUtc()) / DAY)
}

/** "Closes today", "Closes in 3 days", "Apply by 31 Dec 2026". */
export function applyByLabel(applyBy) {
  const left = daysLeft(applyBy)
  if (left == null || left < 0) return ''
  if (left === 0) return 'Closes today'
  if (left === 1) return 'Closes tomorrow'
  if (left <= 7) return `Closes in ${left} days`
  return `Apply by ${formatDate(applyBy)}`
}
