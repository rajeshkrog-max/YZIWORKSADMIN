// Keeps the job feed up to date (spec 0016). One sync per board on its own timetable, run inside the backend, written so that
// it can never hurt the Sera Interview: every board is read inside a try/catch with a timeout, nothing here throws into a
// request, a down database just skips the round, and the time of each attempt is kept in the database so a restart (a deploy)
// never asks a board again early. Remotive allows 4 reads a day, so its gap is 6 hours.
import { NORMALISERS, SOURCE_KEYS } from '../../netlify/lib/marketplace/feedJobs/normalize.js'
import { CAMPUS_JOBS } from '../../netlify/lib/marketplace/feedJobs/campusJobs.js'
import { expireFeedJobs, purgeFeedJobs, upsertFeedJobs } from './feedJobs.js'

const HOUR = 60 * 60 * 1000
const USER_AGENT = 'YZIWorksJobFeed/1.0 (+https://yziworks.com)'
const MAX_BACKOFF = 4 // a failing board is tried again after 1x, 2x, 4x, 8x, then 16x its gap (at most 24 hours)

async function getJson(fetchFn, url, { headers = {}, timeoutMs = 25000 } = {}) {
  const res = await fetchFn(url, { headers: { accept: 'application/json', 'user-agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  return res.json()
}

/** Each board: how often, how to read it, and whether its answer is the whole list. `read` returns the raw records. */
export function feedSources({ env = process.env } = {}) {
  return {
    remotive: {
      intervalMs: 6 * HOUR, // their terms: at most 4 reads a day
      complete: true,
      async read(fetchFn) {
        const data = await getJson(fetchFn, 'https://remotive.com/api/remote-jobs')
        return Array.isArray(data?.jobs) ? data.jobs : []
      },
    },
    arbeitnow: {
      intervalMs: 1 * HOUR, // their list changes hourly
      complete: false,
      staleAfterMs: 21 * 24 * HOUR,
      maxAgeMs: 45 * 24 * HOUR,
      async read(fetchFn) {
        const rows = []
        for (let page = 1; page <= 3; page += 1) {
          const data = await getJson(fetchFn, `https://www.arbeitnow.com/api/job-board-api?page=${page}`)
          const got = Array.isArray(data?.data) ? data.data : []
          rows.push(...got)
          if (got.length < 100) break
        }
        return rows
      },
    },
    oneemt: {
      intervalMs: 1 * HOUR,
      complete: true,
      async read(fetchFn) {
        const data = await getJson(fetchFn, 'https://oms.oneemt.in/index.php?action=get_jobs') // get_jobs only, never their apply endpoint
        if (data?.status !== 'success' || !Array.isArray(data.data)) throw new Error('unexpected answer')
        return data.data
      },
    },
    campus: {
      intervalMs: 1 * HOUR,
      complete: true,
      async read() {
        return CAMPUS_JOBS // no network: a hand kept list
      },
    },
    freelancer: {
      intervalMs: 1 * HOUR,
      complete: false,
      staleAfterMs: 3 * 24 * HOUR, // open projects close fast; one not seen for 3 days is gone
      maxAgeMs: 14 * 24 * HOUR, // the active list also holds very old projects; only the last two weeks are kept
      async read(fetchFn) {
        const headers = env.FREELANCER_ACCESS_TOKEN ? { 'freelancer-oauth-v1': env.FREELANCER_ACCESS_TOKEN } : {}
        const rows = []
        for (let offset = 0; offset < 200; offset += 100) {
          const url = `https://www.freelancer.com/api/projects/0.1/projects/active/?limit=100&offset=${offset}&full_description=true&job_details=true&compact=false&sort_field=time_submitted`
          const data = await getJson(fetchFn, url, { headers })
          const got = data?.result?.projects
          if (!Array.isArray(got)) throw new Error('unexpected answer')
          rows.push(...got)
          if (got.length < 100) break
        }
        return rows
      },
    },
  }
}

/**
 * The timetable. `getPrisma` gives the client or rejects (database off). `sources` is replaceable so tests never reach a board.
 * start() begins the loop; runSource(name) runs one board now (tests, and an admin "sync now" later).
 */
export function createFeedSync({ getPrisma, fetchFn = fetch, sources = feedSources(), log = console.log, now = () => Date.now(), tickMs = 60 * 1000, firstTickMs = 45 * 1000 } = {}) {
  let timer = null
  let busy = false

  async function runSource(name) {
    const cfg = sources[name]
    const normalise = NORMALISERS[name]
    if (!cfg || !normalise) return { ok: false, error: 'unknown source' }
    const prisma = await getPrisma()
    const started = new Date(now())
    // The attempt is written BEFORE the board is asked, so a crash loop can never ask it again and again.
    await prisma.feedSource.upsert({ where: { source: name }, create: { source: name, lastAttemptAt: started }, update: { lastAttemptAt: started } })
    try {
      const raw = await cfg.read(fetchFn)
      const jobs = []
      const seenKeys = new Set()
      for (const r of raw) {
        const job = normalise(r, now())
        if (job && cfg.maxAgeMs && job.postedAt.getTime() < now() - cfg.maxAgeMs) continue
        if (job && !seenKeys.has(job.sourceId)) {
          seenKeys.add(job.sourceId)
          jobs.push(job)
        }
      }
      // A board that normally has jobs and suddenly gives none is a failed read, not "every job is gone".
      if (raw.length === 0 || (raw.length > 0 && jobs.length === 0)) throw new Error('no usable jobs in the answer')
      const stored = await upsertFeedJobs(prisma, name, jobs, new Date(now()))
      const expired = await expireFeedJobs(prisma, name, [...seenKeys], { complete: cfg.complete, staleAfterMs: cfg.staleAfterMs, now: new Date(now()) })
      await purgeFeedJobs(prisma, new Date(now()))
      await prisma.feedSource.update({ where: { source: name }, data: { lastSuccessAt: new Date(now()), lastError: null, consecutiveFailures: 0, lastFetched: raw.length, lastNew: stored.created } })
      log(`[jobfeed] ${name}: ${raw.length} read, ${jobs.length} usable, ${stored.created} new, ${stored.updated} changed, ${expired} expired`)
      return { ok: true, read: raw.length, usable: jobs.length, created: stored.created, updated: stored.updated, expired }
    } catch (err) {
      const reason = String(err?.status ? `HTTP ${err.status}` : err?.name === 'TimeoutError' ? 'timeout' : err?.message ?? 'error').slice(0, 120) // never the body
      log(`[jobfeed] ${name} failed: ${reason}`)
      await prisma.feedSource.update({ where: { source: name }, data: { lastError: reason, consecutiveFailures: { increment: 1 } } }).catch(() => {})
      return { ok: false, error: reason }
    }
  }

  /** Is this board due? Its gap, doubled after each failure in a row (up to 16 times). */
  function due(row, cfg) {
    if (row && row.enabled === false) return false
    if (!row?.lastAttemptAt) return true
    const factor = 2 ** Math.min(row.consecutiveFailures ?? 0, MAX_BACKOFF)
    return now() - row.lastAttemptAt.getTime() >= cfg.intervalMs * factor
  }

  async function tick() {
    if (busy) return
    busy = true
    try {
      const prisma = await getPrisma()
      const rows = await prisma.feedSource.findMany()
      for (const name of SOURCE_KEYS) {
        const cfg = sources[name]
        if (cfg && due(rows.find((r) => r.source === name), cfg)) await runSource(name)
      }
    } catch (err) {
      log(`[jobfeed] round skipped: ${String(err?.message ?? err).slice(0, 100)}`) // database down or off: try again next round
    } finally {
      busy = false
    }
  }

  return {
    runSource,
    tick,
    start() {
      if (timer) return
      const first = setTimeout(() => void tick(), firstTickMs)
      first.unref?.()
      timer = setInterval(() => void tick(), tickMs)
      timer.unref?.()
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
    },
  }
}
