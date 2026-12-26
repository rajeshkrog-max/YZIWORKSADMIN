// One normaliser per job board (spec 0016): a board's record in, one job in our shape out (or null when it cannot be
// used). Pure: no network, no clock except the `now` passed in. Never keeps source HTML. Never throws on odd input.
import { createHash } from 'node:crypto'
import { categoryOf } from './categories.js'
import { countryOf, isRemoteText } from './places.js'
import { htmlToText, oneLine } from './text.js'

export const SOURCES = {
  remotive: { label: 'Remotive', home: 'https://remotive.com/', hosts: ['remotive.com'] },
  arbeitnow: { label: 'Arbeitnow', home: 'https://www.arbeitnow.com/', hosts: ['arbeitnow.com', 'arbeitnow.co.uk', 'arbeitnow.fr', 'arbeitnow.ch', 'arbeitnow.nl'] },
  oneemt: { label: 'EMT HR Solutions', home: 'https://careers.oneemt.in/', hosts: ['careers.oneemt.in'] },
  freelancer: { label: 'Freelancer.com', home: 'https://www.freelancer.com/', hosts: ['freelancer.com'] },
  // Hand picked direct job listings from company career sites (campusJobs.js): each is a real role, never a test or portal page.
  campus: { label: 'Campus hiring', home: null, hosts: ['genpact.wd108.myworkdayjobs.com', 'careers.hcltech.com'] },
}
/** Is Practice offered for jobs from this board? On by default; FEED_PRACTICE_OFF="arbeitnow,freelancer" turns boards off without a deploy. */
export const practiceAllowed = (source, env = {}) =>
  Boolean(SOURCES[source]) && !String(env.FEED_PRACTICE_OFF ?? '').split(',').map((v) => v.trim()).includes(source)

export const SOURCE_KEYS = Object.keys(SOURCES)
/** Boards whose jobs are listed as YZI Works' own ("On YZI Works"): the person applies on YZI Works with a CV, and the board's name is never shown. */
export const YZI_SOURCES = ['oneemt']
/** The rest are "Around the web": Apply opens the job's own page. */
export const WEB_SOURCES = SOURCE_KEYS.filter((k) => !YZI_SOURCES.includes(k))
export const applyAllowed = (source) => YZI_SOURCES.includes(source)
/** Text of a YZI listed job with the board's name taken out ("EMT job code: 12" reads "job code: 12"). */
export const withoutBoardName = (text) =>
  String(text ?? '')
    .replace(/\bEMT HR Solutions\b/gi, 'our recruiter')
    .replace(/\bEMT['\u2019]s\b/g, "our recruiter's")
    .replace(/\bEMT\s+/g, '')
    .replace(/\bEMT\b/g, 'our recruiter')
    .replace(/\S*oneemt\S*/gi, '')
export const JOB_TYPES = ['full_time', 'part_time', 'contract', 'freelance', 'internship', 'temporary', 'other']

const DESCRIPTION_MAX = 6000
const DAY = 24 * 60 * 60 * 1000

/** The link, only when it is https and on the board's own host (so a feed cannot send people elsewhere). */
export function safeUrl(source, value) {
  try {
    const u = new URL(String(value ?? '').trim())
    if (u.protocol !== 'https:') return null
    const host = u.hostname.toLowerCase().replace(/^www\./, '')
    if (!SOURCES[source].hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null
    u.hash = ''
    return u.toString().slice(0, 600)
  } catch {
    return null
  }
}

export function jobTypeOf(...values) {
  const s = values.flat().filter(Boolean).join(' ').toLowerCase()
  if (!s.trim()) return null
  if (/intern|werkstudent|praktik|working student|trainee/.test(s)) return 'internship'
  if (/part[ _-]?time|teilzeit|minijob/.test(s)) return 'part_time'
  if (/freelance|self[- ]employed/.test(s)) return 'freelance'
  if (/contract|befristet|fixed[- ]term/.test(s)) return 'contract'
  if (/temporary|temp\b|seasonal/.test(s)) return 'temporary'
  if (/full[ _-]?time|vollzeit|permanent|festanstellung/.test(s)) return 'full_time'
  return 'other'
}

function when(value, now) {
  const ms = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(String(value ?? ''))
  if (!Number.isFinite(ms) || ms < Date.UTC(2000, 0, 1)) return null
  return new Date(Math.min(ms, now + DAY)) // a date in the future is clamped, never trusted
}

const list = (v, n = 10) => (Array.isArray(v) ? v : []).map((t) => oneLine(t, 40)).filter(Boolean).slice(0, n)

function finish(source, job, now) {
  const url = safeUrl(source, job.url)
  const title = oneLine(job.title, 200)
  const postedAt = when(job.posted, now)
  if (!url || !title || !job.sourceId || !postedAt) return null
  const description = htmlToText(job.description, DESCRIPTION_MAX) || title
  const tags = [...new Set(job.tags ?? [])].slice(0, 10)
  const out = {
    source,
    sourceId: String(job.sourceId).slice(0, 200),
    url,
    title,
    company: oneLine(job.company, 120) || null,
    description,
    locationText: oneLine(job.location, 160) || null,
    country: job.country ?? countryOf(job.location, job.countryFallback ?? null),
    remote: Boolean(job.remote),
    jobType: job.jobType ?? null,
    category: categoryOf({ sourceCategory: job.sourceCategory, title, tags }),
    sourceCategory: oneLine(job.sourceCategory, 80) || null,
    tags,
    salaryText: oneLine(job.salary, 120) || null,
    postedAt,
  }
  out.contentHash = createHash('sha256').update(JSON.stringify([out.url, out.title, out.company, out.description, out.locationText, out.remote, out.jobType, out.salaryText, out.tags, out.category])).digest('hex')
  return out
}

export function fromRemotive(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null
  const where = oneLine(raw.candidate_required_location, 160)
  return finish('remotive', {
    sourceId: raw.id,
    url: raw.url,
    title: raw.title,
    company: raw.company_name,
    description: raw.description,
    location: where || 'Worldwide',
    remote: true, // a Remotive job is remote by definition
    country: countryOf(where, null),
    jobType: jobTypeOf(raw.job_type),
    sourceCategory: raw.category,
    tags: list(raw.tags),
    salary: raw.salary,
    posted: raw.publication_date ? `${String(raw.publication_date).replace(/Z$/, '')}Z` : null, // Remotive times carry no zone: UTC
  }, now)
}

export function fromArbeitnow(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null
  return finish('arbeitnow', {
    sourceId: raw.slug,
    url: raw.url,
    title: raw.title,
    company: raw.company_name,
    description: raw.description,
    location: raw.location,
    remote: raw.remote === true || isRemoteText(raw.location),
    countryFallback: 'Germany', // Arbeitnow is a German board: a city with no country named is in Germany
    jobType: jobTypeOf(raw.job_types),
    sourceCategory: null,
    tags: list(raw.tags),
    posted: raw.created_at,
  }, now)
}

export function fromOneemt(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || (raw.status && String(raw.status).toLowerCase() !== 'open')) return null
  const code = oneLine(raw.job_code, 20)
  const parts = [raw.overview, raw.responsibilities && `Responsibilities:\n${raw.responsibilities}`, raw.requirements && `Requirements:\n${raw.requirements}`, code && `Job code: ${code}`]
  const created = String(raw.created_at ?? '').trim().replace(' ', 'T')
  return finish('oneemt', {
    sourceId: raw.id,
    url: 'https://careers.oneemt.in/', // their page has no link per job; the job code is in the text
    title: raw.title,
    company: 'EMT HR Solutions',
    description: parts.filter(Boolean).join('\n\n'),
    location: raw.location,
    remote: isRemoteText(raw.location),
    countryFallback: 'India',
    jobType: jobTypeOf(raw.job_type),
    sourceCategory: null,
    tags: code ? [`Job code ${code}`] : [],
    salary: raw.salary,
    posted: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(created) ? `${created}+05:30` : null, // their ERP writes Indian time
  }, now)
}

export function fromFreelancer(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || raw.deleted || raw.nonpublic) return null
  if (raw.status && raw.status !== 'active') return null
  if (raw.frontend_project_status && raw.frontend_project_status !== 'open') return null
  const skills = Array.isArray(raw.jobs) ? raw.jobs : []
  const sign = oneLine(raw.currency?.sign ?? raw.currency?.code ?? '', 6)
  const code = oneLine(raw.currency?.code ?? '', 6)
  const min = Number(raw.budget?.minimum)
  const max = Number(raw.budget?.maximum)
  const money = Number.isFinite(min) && min > 0 ? `${sign}${Math.round(min)}${Number.isFinite(max) && max > min ? ` - ${sign}${Math.round(max)}` : ''} ${code}${raw.type === 'hourly' ? ' per hour' : ''}`.trim() : null
  return finish('freelancer', {
    sourceId: raw.id,
    url: raw.seo_url ? `https://www.freelancer.com/projects/${String(raw.seo_url).replace(/^\/+/, '')}` : null,
    title: raw.title,
    company: null, // Freelancer does not name the client
    description: raw.description || raw.preview_description,
    location: raw.local ? oneLine(raw.location?.country?.name ?? '', 80) || 'On site (local job)' : 'Remote',
    remote: !raw.local,
    jobType: 'freelance',
    sourceCategory: skills[0]?.category?.name ?? null,
    tags: list(skills.map((j) => j?.name)),
    salary: money,
    posted: raw.time_submitted ?? raw.submitdate,
  }, now)
}

/** A hand picked direct job post (campusJobs.js). The link must be on one of the allowed company career hosts. */
export function fromCampus(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null
  return finish('campus', {
    sourceId: raw.id,
    url: raw.url,
    title: raw.title,
    company: raw.company,
    description: raw.description,
    location: raw.location || 'India',
    remote: Boolean(raw.remote),
    countryFallback: 'India',
    jobType: raw.jobType || 'full_time',
    sourceCategory: null,
    tags: Array.isArray(raw.tags) && raw.tags.length ? raw.tags : ['Freshers'],
    posted: raw.posted ? `${String(raw.posted)}T00:00:00+05:30` : null,
  }, now)
}

export const NORMALISERS = { remotive: fromRemotive, arbeitnow: fromArbeitnow, oneemt: fromOneemt, freelancer: fromFreelancer, campus: fromCampus }
