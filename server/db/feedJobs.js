// Jobs read from other job boards (spec 0016): store what a sync gives, expire what a board dropped, and read it back
// for the Work page with filters and cursor pages. Public data only: nothing here is personal.
import { CATEGORY_LABELS } from '../../netlify/lib/marketplace/feedJobs/categories.js'
import { POSTED_WINDOWS } from '../../netlify/lib/marketplace/feedJobs/filters.js'
import { SOURCES, SOURCE_KEYS, WEB_SOURCES, YZI_SOURCES, withoutBoardName } from '../../netlify/lib/marketplace/feedJobs/normalize.js'
import { MarketplaceError, notFound } from './errors.js'

const DAY = 24 * 60 * 60 * 1000
const CHUNK = 200
const chunks = (list, n = CHUNK) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n))

/** Store a board's jobs: new ones are added, changed ones updated, the rest only marked as seen. → { created, updated, seen } */
export async function upsertFeedJobs(prisma, source, jobs, now = new Date()) {
  let created = 0
  let updated = 0
  const seen = []
  for (const batch of chunks(jobs)) {
    const existing = await prisma.feedJob.findMany({ where: { source, sourceId: { in: batch.map((j) => j.sourceId) } }, select: { id: true, sourceId: true, contentHash: true } })
    const byId = new Map(existing.map((e) => [e.sourceId, e]))
    const fresh = batch.filter((j) => !byId.has(j.sourceId))
    if (fresh.length) {
      const result = await prisma.feedJob.createMany({ data: fresh.map((j) => ({ ...j, firstSeenAt: now, lastSeenAt: now })), skipDuplicates: true })
      created += result.count
    }
    const unchanged = []
    for (const job of batch) {
      const row = byId.get(job.sourceId)
      if (!row) continue
      if (row.contentHash === job.contentHash) {
        unchanged.push(row.id)
        continue
      }
      await prisma.feedJob.update({ where: { id: row.id }, data: { ...job, lastSeenAt: now, missedSyncs: 0, active: true } })
      updated += 1
    }
    if (unchanged.length) await prisma.feedJob.updateMany({ where: { id: { in: unchanged } }, data: { lastSeenAt: now, missedSyncs: 0, active: true } })
    seen.push(...batch.map((j) => j.sourceId))
  }
  return { created, updated, seen: seen.length }
}

/**
 * After a sync: a board that gave its whole list (`complete`) loses a job after it is missing twice in a row; a board that
 * gave only its newest jobs loses a job not seen for `staleAfterMs`. → how many jobs were switched off.
 */
export async function expireFeedJobs(prisma, source, seenIds, { complete, staleAfterMs = 14 * DAY, now = new Date() } = {}) {
  if (complete) {
    const where = { source, active: true, ...(seenIds.length ? { sourceId: { notIn: seenIds } } : {}) }
    // An empty list from a board that normally has jobs is treated as a failed read by the caller, never as "all gone".
    await prisma.feedJob.updateMany({ where, data: { missedSyncs: { increment: 1 } } })
    const gone = await prisma.feedJob.updateMany({ where: { source, active: true, missedSyncs: { gte: 2 } }, data: { active: false } })
    return gone.count
  }
  const gone = await prisma.feedJob.updateMany({ where: { source, active: true, lastSeenAt: { lt: new Date(now.getTime() - staleAfterMs) } }, data: { active: false } })
  return gone.count
}

/** Old switched off jobs are deleted after 60 days so the table stays small. */
export async function purgeFeedJobs(prisma, now = new Date()) {
  const r = await prisma.feedJob.deleteMany({ where: { active: false, lastSeenAt: { lt: new Date(now.getTime() - 60 * DAY) } } })
  return r.count
}

// ---- reading ----------------------------------------------------------------------------------------------------

const SNIPPET = 280
export const CONFIDENTIAL_EMPLOYER = 'Confidential Employer'

/** What the browser gets. The list carries a short snippet; the detail the whole plain text. */
export function feedJobOut(row, { detail = false } = {}) {
  const src = SOURCES[row.source]
  // A job listed as YZI Works' own (spec 0019) never shows the board: no name, no link, the person applies here.
  const yzi = YZI_SOURCES.includes(row.source)
  const text = yzi ? withoutBoardName(row.description) : row.description
  const snippet = text.length > SNIPPET ? `${text.slice(0, SNIPPET).replace(/\s+\S*$/, '')}…` : text
  return {
    id: row.id,
    source: row.source,
    applyVia: yzi ? 'yzi' : 'link',
    sourceLabel: yzi ? '' : (src?.label ?? row.source),
    sourceHome: yzi ? null : (src?.home ?? null),
    url: yzi ? null : row.url,
    title: yzi ? withoutBoardName(row.title) : row.title,
    company: yzi ? CONFIDENTIAL_EMPLOYER : row.company, // the board is a recruiter, not the employer
    locationText: row.locationText,
    country: row.country,
    remote: row.remote,
    jobType: row.jobType,
    category: row.category,
    categoryLabel: CATEGORY_LABELS[row.category] ?? CATEGORY_LABELS.other,
    tags: row.tags,
    salaryText: row.salaryText,
    postedAt: row.postedAt.toISOString(),
    ...(detail ? { description: text } : { snippet }),
  }
}

/** The Prisma filter for the checked filters (always active jobs only). */
export function feedWhere(filters = {}, now = Date.now()) {
  const and = [{ active: true }]
  if (filters.source) and.push({ source: { in: filters.source } })
  if (filters.category) and.push({ category: { in: filters.category } })
  if (filters.type) and.push({ jobType: { in: filters.type } })
  if (filters.workplace) and.push({ remote: filters.workplace === 'remote' })
  if (filters.country) and.push({ country: { equals: filters.country, mode: 'insensitive' } })
  if (filters.posted) and.push({ postedAt: { gte: new Date(now - POSTED_WINDOWS[filters.posted]) } })
  for (const word of filters.words ?? []) {
    const matches = [
      { title: { contains: word, mode: 'insensitive' } },
      { company: { contains: word, mode: 'insensitive' } },
      { description: { contains: word, mode: 'insensitive' } },
    ]
    const hiddenTerm = word === 'emt' || word.includes('oneemt')
    and.push(
      hiddenTerm
        ? { AND: [{ source: { notIn: YZI_SOURCES } }, { OR: matches }] }
        : { OR: [matches[0], matches[2], { AND: [{ source: { notIn: YZI_SOURCES } }, matches[1]] }] },
    )
  }
  return { AND: and }
}

const FEED_LIST_SELECT = {
  id: true,
  source: true,
  url: true,
  title: true,
  company: true,
  locationText: true,
  country: true,
  remote: true,
  jobType: true,
  category: true,
  tags: true,
  salaryText: true,
  postedAt: true,
}

/** One page, newest first. `total` is counted on the first page only. → { items, nextCursor, total } */
export async function listFeedJobs(prisma, { filters = {}, limit = 20, cursor = null, now = Date.now() } = {}) {
  const where = feedWhere(filters, now)
  // `cursor` is the id of the last job of the page before; the page after it starts right behind that job.
  // Run the page fetch and total count in parallel, and omit full 6 KB descriptions from the main scan.
  const [rows, total] = await Promise.all([
    prisma.feedJob.findMany({
      where,
      select: FEED_LIST_SELECT,
      orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
    cursor ? null : prisma.feedJob.count({ where }),
  ])
  const more = rows.length > limit
  const items = rows.slice(0, limit)
  const ids = items.map((r) => r.id)
  const snippetRows = ids.length
    ? await prisma.$queryRaw`SELECT id, left(description, 1000) AS description FROM "feed_jobs" WHERE id = ANY(${ids}::uuid[])`
    : []
  const byId = new Map(snippetRows.map((r) => [r.id, r.description]))
  return {
    items: items.map((r) => feedJobOut({ ...r, description: byId.get(r.id) ?? '' })),
    nextCursor: more ? items[items.length - 1].id : null,
    total,
  }
}

export async function getFeedJob(prisma, id) {
  if (!/^[0-9a-fA-F-]{36}$/.test(String(id))) throw notFound()
  const row = await prisma.feedJob.findFirst({ where: { id: String(id), active: true } })
  if (!row) throw notFound()
  return feedJobOut(row, { detail: true })
}

// Counts for the filter lists. Cached for 5 minutes: a filter list does not need to be to the second.
// Coalesce concurrent cold-cache requests onto a single DB round-trip.
let facetCache = { at: 0, value: null }
let facetInFlight = null
export async function feedFacets(prisma, { now = Date.now(), ttlMs = 5 * 60 * 1000 } = {}) {
  if (facetCache.value && now - facetCache.at < ttlMs) return facetCache.value
  if (facetInFlight) return facetInFlight
  const by = (field) => prisma.feedJob.groupBy({ by: [field], where: { active: true }, _count: { _all: true } })
  const run = Promise.all([by('source'), by('category'), by('jobType'), by('country'), by('remote')]).then(([source, category, jobType, country, remote]) => {
    const rows = (list, field) => list.filter((r) => r[field]).map((r) => ({ value: r[field], count: r._count._all })).sort((a, b) => b.count - a.count)
    const value = {
      sources: WEB_SOURCES.map((key) => ({ value: key, label: SOURCES[key].label, count: source.find((r) => r.source === key)?._count._all ?? 0 })),
      categories: rows(category, 'category').map((r) => ({ ...r, label: CATEGORY_LABELS[r.value] ?? r.value })),
      types: rows(jobType, 'jobType'),
      countries: rows(country, 'country').slice(0, 20),
      workplace: { remote: remote.find((r) => r.remote === true)?._count._all ?? 0, onsite: remote.find((r) => r.remote === false)?._count._all ?? 0 },
    }
    facetCache = { at: now, value }
    return value
  })
  facetInFlight = run
  try {
    return await run
  } finally {
    if (facetInFlight === run) facetInFlight = null
  }
}
export const resetFeedFacetCache = () => {
  facetCache = { at: 0, value: null }
  facetInFlight = null
}

// ---- feed status ------------------------------------------------------------------------------------------------

export async function listFeedSources(prisma) {
  const rows = await prisma.feedSource.findMany()
  const counts = await prisma.feedJob.groupBy({ by: ['source'], where: { active: true }, _count: { _all: true } })
  return SOURCE_KEYS.map((key) => {
    const r = rows.find((x) => x.source === key)
    return {
      source: key,
      label: SOURCES[key].label,
      enabled: r?.enabled ?? true,
      activeJobs: counts.find((c) => c.source === key)?._count._all ?? 0,
      lastAttemptAt: r?.lastAttemptAt?.toISOString() ?? null,
      lastSuccessAt: r?.lastSuccessAt?.toISOString() ?? null,
      lastError: r?.lastError ?? null,
      consecutiveFailures: r?.consecutiveFailures ?? 0,
      lastFetched: r?.lastFetched ?? 0,
      lastNew: r?.lastNew ?? 0,
    }
  })
}

// ---- saved jobs (a signed in person's own list) -----------------------------------------------------------------

const SAVED_CAP = 200

/** Save a job for this person. Saving twice is fine. The job must still be listed. */
export async function saveFeedJob(prisma, userId, jobId) {
  if (!/^[0-9a-fA-F-]{36}$/.test(String(jobId))) throw notFound()
  const job = await prisma.feedJob.findFirst({ where: { id: String(jobId), active: true }, select: { id: true } })
  if (!job) throw notFound()
  const have = await prisma.feedJobSave.count({ where: { userId } })
  const already = await prisma.feedJobSave.findUnique({ where: { userId_feedJobId: { userId, feedJobId: job.id } } })
  if (!already && have >= SAVED_CAP) throw new MarketplaceError(409, { error: 'too_many_saved', message: `You can keep up to ${SAVED_CAP} saved jobs. Remove one to save another.` })
  await prisma.feedJobSave.upsert({
    where: { userId_feedJobId: { userId, feedJobId: job.id } },
    create: { userId, feedJobId: job.id },
    update: {},
  })
}

export async function unsaveFeedJob(prisma, userId, jobId) {
  if (!/^[0-9a-fA-F-]{36}$/.test(String(jobId))) return
  await prisma.feedJobSave.deleteMany({ where: { userId, feedJobId: String(jobId) } })
}

/** This person's saved jobs still listed, the newest save first. */
export async function listSavedFeedJobs(prisma, userId) {
  const rows = await prisma.feedJobSave.findMany({
    where: { userId, feedJob: { active: true } },
    orderBy: { createdAt: 'desc' },
    take: SAVED_CAP,
    include: { feedJob: true },
  })
  return rows.map((r) => feedJobOut(r.feedJob))
}
