// The job feed (spec 0016): storing, expiring, filtering and paging jobs from other boards, the sync against fake boards,
// the public routes, and that these jobs never reach search engine data.
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { startTestApp } from './testApp.js'
import { NORMALISERS } from '../../netlify/lib/marketplace/feedJobs/normalize.js'
import { expireFeedJobs, feedFacets, listFeedJobs, resetFeedFacetCache, upsertFeedJobs } from '../db/feedJobs.js'
import { createFeedSync } from '../db/feedSync.js'

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../netlify/lib/marketplace/feedJobs/fixtures')
const load = (n) => JSON.parse(readFileSync(path.join(dir, n), 'utf8'))
const NOW = Date.now()
const DAY = 86400000

let app
before(async () => {
  app = await startTestApp()
})
after(() => app.close())
beforeEach(async () => {
  await app.prisma.feedJob.deleteMany()
  await app.prisma.feedSource.deleteMany()
  resetFeedFacetCache()
})

const job = (n, over = {}) => ({
  source: 'remotive',
  sourceId: `r-${n}`,
  url: `https://remotive.com/jobs/${n}`,
  title: `Job ${n}`,
  company: `Co ${n % 3}`,
  description: `Plain text for job ${n}`,
  locationText: 'Worldwide',
  country: null,
  remote: true,
  jobType: 'full_time',
  category: 'software',
  sourceCategory: null,
  tags: [],
  salaryText: null,
  postedAt: new Date(NOW - n * 3600000),
  contentHash: `h${n}`.padEnd(64, '0'),
  ...over,
})

test('upsert adds new jobs, updates changed ones and only marks the same ones as seen', async () => {
  const first = await upsertFeedJobs(app.prisma, 'remotive', [job(1), job(2)])
  assert.deepEqual(first, { created: 2, updated: 0, seen: 2 })
  const second = await upsertFeedJobs(app.prisma, 'remotive', [job(1), job(2, { title: 'Renamed', contentHash: 'x'.repeat(64) })])
  assert.deepEqual(second, { created: 0, updated: 1, seen: 2 })
  assert.equal(await app.prisma.feedJob.count(), 2)
  assert.equal((await app.prisma.feedJob.findFirst({ where: { sourceId: 'r-2' } })).title, 'Renamed')
})

test('cursor paging walks every job once, newest first, with the total on the first page only', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', Array.from({ length: 25 }, (_, i) => job(i + 1)))
  const seen = []
  let cursor = null
  let pages = 0
  let total
  do {
    const page = await listFeedJobs(app.prisma, { limit: 10, cursor })
    if (!cursor) total = page.total
    else assert.equal(page.total, null)
    seen.push(...page.items.map((i) => i.title))
    cursor = page.nextCursor
    pages += 1
  } while (cursor)
  assert.equal(total, 25)
  assert.equal(pages, 3)
  assert.equal(new Set(seen).size, 25)
  assert.equal(seen[0], 'Job 1') // the most recent
})

test('filters narrow the list: words, source, workplace, country, window', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', [job(1, { title: 'React Developer' }), job(2, { title: 'Nurse', category: 'healthcare', remote: false, country: 'India' }), job(3, { postedAt: new Date(NOW - 10 * DAY) })])
  await upsertFeedJobs(app.prisma, 'oneemt', [job(9, { source: 'oneemt', sourceId: 'e-9', url: 'https://careers.oneemt.in/', title: 'Sales Manager', country: 'India', remote: false })])
  const ids = async (filters) => (await listFeedJobs(app.prisma, { filters })).items.map((i) => i.title).sort()
  assert.deepEqual(await ids({ words: ['react'] }), ['React Developer'])
  assert.deepEqual(await ids({ words: ['developer', 'react'] }), ['React Developer'])
  assert.deepEqual(await ids({ source: ['oneemt'] }), ['Sales Manager'])
  assert.deepEqual(await ids({ workplace: 'onsite' }), ['Nurse', 'Sales Manager'])
  assert.deepEqual(await ids({ country: 'india' }), ['Nurse', 'Sales Manager'])
  assert.deepEqual(await ids({ posted: '7d' }), ['Job 9', 'Nurse', 'React Developer'].filter((t) => t !== 'Job 9').concat('Sales Manager').sort())
  assert.deepEqual(await ids({ category: ['healthcare'] }), ['Nurse'])
})

test('a complete board loses a job after it is missing from two syncs; a partial board by age', async () => {
  await upsertFeedJobs(app.prisma, 'oneemt', [job(1, { source: 'oneemt', sourceId: 'e-1' }), job(2, { source: 'oneemt', sourceId: 'e-2' })])
  assert.equal(await expireFeedJobs(app.prisma, 'oneemt', ['e-1'], { complete: true }), 0)
  assert.equal((await listFeedJobs(app.prisma)).total, 2)
  assert.equal(await expireFeedJobs(app.prisma, 'oneemt', ['e-1'], { complete: true }), 1)
  assert.equal((await listFeedJobs(app.prisma)).total, 1)

  await upsertFeedJobs(app.prisma, 'freelancer', [job(5, { source: 'freelancer', sourceId: 'f-5', url: 'https://www.freelancer.com/projects/5' })], new Date(NOW - 4 * DAY))
  assert.equal(await expireFeedJobs(app.prisma, 'freelancer', [], { complete: false, staleAfterMs: 3 * DAY, now: new Date(NOW) }), 1)
})

test('facets count active jobs and are cached', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', [job(1), job(2, { remote: false })])
  const f = await feedFacets(app.prisma)
  assert.equal(f.sources.find((s) => s.value === 'remotive').count, 2)
  assert.deepEqual(f.workplace, { remote: 1, onsite: 1 })
  await upsertFeedJobs(app.prisma, 'remotive', [job(3)])
  assert.equal((await feedFacets(app.prisma)).sources.find((s) => s.value === 'remotive').count, 2) // still cached
})

// ---- the sync ---------------------------------------------------------------------------------------------------

function fakeSources(read, over = {}) {
  return { remotive: { intervalMs: 6 * 3600000, complete: true, read, ...over } }
}

test('a sync stores usable jobs, records the attempt, and a second read changes nothing', async () => {
  const rows = load('remotive.json').jobs
  const sync = createFeedSync({ getPrisma: async () => app.prisma, sources: fakeSources(async () => rows), log: () => {} })
  const r = await sync.runSource('remotive')
  assert.equal(r.ok, true)
  assert.ok(r.created > 0)
  const again = await sync.runSource('remotive')
  assert.equal(again.created, 0)
  assert.equal(again.updated, 0)
  const state = await app.prisma.feedSource.findUnique({ where: { source: 'remotive' } })
  assert.ok(state.lastSuccessAt && state.lastError === null && state.consecutiveFailures === 0)
})

test('a failing or empty board keeps its jobs and counts the failure', async () => {
  const rows = load('remotive.json').jobs
  await createFeedSync({ getPrisma: async () => app.prisma, sources: fakeSources(async () => rows), log: () => {} }).runSource('remotive')
  const before = await app.prisma.feedJob.count({ where: { active: true } })
  const bad = createFeedSync({ getPrisma: async () => app.prisma, sources: fakeSources(async () => []), log: () => {} })
  const r1 = await bad.runSource('remotive')
  const r2 = await createFeedSync({ getPrisma: async () => app.prisma, sources: fakeSources(async () => { throw Object.assign(new Error('x'), { status: 503 }) }), log: () => {} }).runSource('remotive')
  assert.equal(r1.ok, false)
  assert.equal(r2.error, 'HTTP 503')
  assert.equal(await app.prisma.feedJob.count({ where: { active: true } }), before)
  const state = await app.prisma.feedSource.findUnique({ where: { source: 'remotive' } })
  assert.equal(state.consecutiveFailures, 2)
})

test('a tick asks only the boards that are due, and backs off after failures', async () => {
  let reads = 0
  const sources = fakeSources(async () => { reads += 1; return load('remotive.json').jobs })
  let clock = NOW
  const sync = createFeedSync({ getPrisma: async () => app.prisma, sources, log: () => {}, now: () => clock })
  await sync.tick()
  assert.equal(reads, 1)
  clock += 3600000
  await sync.tick()
  assert.equal(reads, 1) // not due: 6 hour gap
  clock += 6 * 3600000
  await sync.tick()
  assert.equal(reads, 2)
})

test('a tick with the database down does not throw', async () => {
  const sync = createFeedSync({ getPrisma: async () => { throw new Error('db down') }, sources: fakeSources(async () => []), log: () => {} })
  await sync.tick()
})

// ---- the routes -------------------------------------------------------------------------------------------------

test('guests list, filter, page and open jobs; bad filters are refused; answers say noindex', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', Array.from({ length: 12 }, (_, i) => job(i + 1)))
  const first = await fetch(`${app.base}/api/marketplace/feed-jobs?limit=10`, { headers: { cookie: 'yzi_mp=ignored-on-public-route' } })
  assert.equal(first.status, 200)
  assert.match(first.headers.get('x-robots-tag'), /noindex/)
  assert.equal(first.headers.get('cache-control'), 'public, max-age=60')
  assert.equal(first.headers.get('vary'), 'Accept-Encoding')
  assert.equal(first.headers.get('set-cookie'), null)
  const page1 = await first.json()
  assert.equal(page1.items.length, 10)
  assert.equal(page1.total, 12)
  const page2 = await (await fetch(`${app.base}/api/marketplace/feed-jobs?limit=10&cursor=${page1.nextCursor}`)).json()
  assert.equal(page2.items.length, 2)
  assert.equal(page2.nextCursor, null)
  assert.equal((await fetch(`${app.base}/api/marketplace/feed-jobs?source=bogus`)).status, 400)
  const oneRes = await fetch(`${app.base}/api/marketplace/feed-jobs/${page1.items[0].id}`)
  assert.equal(oneRes.headers.get('cache-control'), 'public, max-age=60')
  const one = await oneRes.json()
  assert.ok(one.job.description && one.job.url.startsWith('https://'))
  assert.equal((await fetch(`${app.base}/api/marketplace/feed-jobs/0190aaaa-bbbb-7ccc-8ddd-eeeeffff0000`)).status, 404)
  const facetsRes = await fetch(`${app.base}/api/marketplace/feed-jobs/facets`)
  assert.equal(facetsRes.status, 200)
  assert.equal(facetsRes.headers.get('cache-control'), 'public, max-age=60')
  assert.equal(facetsRes.headers.get('vary'), 'Accept-Encoding')
})

test('concurrent cold-cache feedFacets calls share one round of queries and listFeedJobs truncates long snippets safely', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', [job(1, { description: `${'alpha beta gamma '.repeat(120)}` })])
  const longPage = await listFeedJobs(app.prisma, { limit: 10 })
  assert.equal(longPage.total, 1)
  assert.ok(longPage.items[0].snippet.length <= 282 && longPage.items[0].snippet.endsWith('…'))
  let calls = 0
  const spy = {
    feedJob: {
      groupBy: (args) => {
        calls += 1
        return app.prisma.feedJob.groupBy(args)
      },
    },
  }
  const [a, b] = await Promise.all([feedFacets(spy), feedFacets(spy)])
  assert.deepEqual(a, b)
  assert.equal(calls, 5, 'two concurrent cold calls should run only 5 groupBy queries total, not 10')
})

test('the feed status is for admins only', async () => {
  const guest = await fetch(`${app.base}/api/marketplace/hr/feeds`)
  assert.equal(guest.status, 401)
  const person = await app.signIn('feed-person@app.test', 'P')
  assert.ok([401, 403].includes((await person.get('/hr/feeds')).status))
  const owner = await app.signIn('owner@app.test', 'Owner')
  const r = await owner.get('/hr/feeds')
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.items.map((i) => i.source).sort(), ['arbeitnow', 'campus', 'freelancer', 'oneemt', 'remotive'])
})

test('jobs from other boards never appear in the sitemap or in search engine job data', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', [job(1, { title: 'Unique Feed Title Zed' })])
  const sitemap = await app.guest('/sitemap.xml')
  assert.ok(!sitemap.text.includes('remotive.com'))
  assert.ok(!sitemap.text.includes('Unique Feed Title Zed'))
  for (const p of ['/jobs', '/opportunities']) {
    const r = await app.guest(p)
    assert.ok(!JSON.stringify(r.body ?? r.text).includes('Unique Feed Title Zed'), p)
  }
})

test('saving a job needs a sign in, is private to the person, can be undone and drops with a closed job', async () => {
  await upsertFeedJobs(app.prisma, 'remotive', [job(1), job(2)])
  const [a, b] = await app.prisma.feedJob.findMany({ orderBy: { sourceId: 'asc' } })
  const guestList = await fetch(`${app.base}/api/marketplace/feed-saves`)
  assert.equal(guestList.status, 401)
  const guestSave = await fetch(`${app.base}/api/marketplace/feed-saves/${a.id}`, { method: 'PUT', headers: { origin: 'http://localhost:5173', 'x-yzi-client': 'web' } })
  assert.equal(guestSave.status, 401)

  const ann = await app.signIn('save-ann@app.test', 'Ann')
  const bob = await app.signIn('save-bob@app.test', 'Bob')
  assert.equal((await ann.put(`/feed-saves/${a.id}`)).status, 200)
  assert.equal((await ann.put(`/feed-saves/${a.id}`)).status, 200) // twice is fine
  assert.equal((await ann.put(`/feed-saves/${b.id}`)).status, 200)
  assert.equal((await ann.put('/feed-saves/00000000-0000-7000-8000-000000000000')).status, 404)
  const list = await ann.get('/feed-saves')
  assert.equal(list.status, 200)
  assert.deepEqual(list.body.items.map((i) => i.id), [b.id, a.id]) // newest save first
  assert.equal(list.body.items[0].practice, true)
  assert.deepEqual((await bob.get('/feed-saves')).body.items, []) // private

  assert.equal((await ann.call('DELETE', `/feed-saves/${b.id}`)).status, 200)
  assert.deepEqual((await ann.get('/feed-saves')).body.items.map((i) => i.id), [a.id])
  await app.prisma.feedJob.update({ where: { id: a.id }, data: { active: false } })
  assert.deepEqual((await ann.get('/feed-saves')).body.items, []) // a job that is no longer listed is not shown
})

// Last on purpose: a refused row makes the in process test database drop its connection.
test('the database refuses a link that is not https', async () => {
  await assert.rejects(upsertFeedJobs(app.prisma, 'remotive', [job(1, { url: 'http://remotive.com/x' })]))
})
