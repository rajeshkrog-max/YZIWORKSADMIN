// Applying with a CV for a job listed as YZI Works' own (spec 0019): who may apply, what is stored, what HR can read, and that the
// partner board's name never reaches the page. Developer mocks only, against PGlite and an in memory file store.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { upsertFeedJobs } from '../db/feedJobs.js'

const ORIGIN = 'http://localhost:5173'
const objects = new Map()
const storage = {
  bucket: 'test-bucket',
  put: async (key, body) => void objects.set(key, Buffer.from(body)),
  get: async (key) => objects.get(key),
  remove: async (key) => void objects.delete(key),
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF')

let app
let EMT
let WEB
before(async () => {
  app = await startTestApp({ storage })
  const base = { url: 'https://careers.oneemt.in/', company: 'EMT HR Solutions', locationText: 'Mumbai', country: 'India', remote: false, jobType: 'full_time', category: 'sales', sourceCategory: null, tags: [], salaryText: '10 LPA', postedAt: new Date(), contentHash: 'e'.padEnd(64, '0') }
  await upsertFeedJobs(app.prisma, 'oneemt', [{ ...base, source: 'oneemt', sourceId: 'e-1', title: 'Sales Manager', description: 'A global company is hiring.\n\nEMT job code: 77' }])
  await upsertFeedJobs(app.prisma, 'remotive', [{ ...base, source: 'remotive', sourceId: 'r-1', url: 'https://remotive.com/jobs/1', company: 'Acme', title: 'Web Dev', contentHash: 'f'.padEnd(64, '0'), description: 'Build things.' }])
  const rows = await app.prisma.feedJob.findMany()
  EMT = rows.find((r) => r.source === 'oneemt').id
  WEB = rows.find((r) => r.source === 'remotive').id
})
after(() => app.close())

const apply = (cookie, id, body = PDF, headers = {}) =>
  fetch(`${app.base}/api/marketplace/feed-jobs/${id}/apply`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'x-yzi-client': 'web', 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('My CV.pdf'), ...(cookie ? { cookie } : {}), ...headers },
    body,
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))

test('the partner board is never named: no company, link, source key or board label on a YZI listed job, and web jobs still link out', async () => {
  const a = await fetch(`${app.base}/api/marketplace/feed-jobs/${EMT}`).then((r) => r.json())
  assert.equal(a.job.applyVia, 'yzi')
  assert.equal(a.job.company, 'Confidential Employer')
  assert.equal(a.job.url, null)
  assert.equal(a.job.sourceLabel, '')
  assert.equal('source' in a.job, false)
  assert.ok(!JSON.stringify(a).match(/EMT|oneemt/i), 'no EMT or source key anywhere in the answer')
  assert.match(a.job.description, /job code: 77/i)
  const w = await fetch(`${app.base}/api/marketplace/feed-jobs/${WEB}`).then((r) => r.json())
  assert.equal(w.job.applyVia, 'link')
  assert.equal(w.job.url, 'https://remotive.com/jobs/1')
  assert.equal('source' in w.job, false)
  assert.equal((await fetch(`${app.base}/api/marketplace/feed-jobs?source=oneemt`)).status, 400)
  const list = await fetch(`${app.base}/api/marketplace/feed-jobs?tab=yzi`).then((r) => r.json())
  assert.equal(list.items.length, 1)
  assert.ok(!JSON.stringify(list).match(/EMT|oneemt/i))
  const search = await fetch(`${app.base}/api/marketplace/feed-jobs?tab=yzi&q=emt`).then((r) => r.json())
  assert.equal(search.items.length, 0, 'searching the hidden company name matches nothing')
  const facets = await fetch(`${app.base}/api/marketplace/feed-jobs/facets`).then((r) => r.json())
  assert.ok(!JSON.stringify(facets).match(/EMT|oneemt/i), 'facets never expose the partner board')
})

test('a guest cannot apply; a web job cannot be applied for here; the file must be a PDF', async () => {
  assert.equal((await apply(null, EMT)).status, 401)
  const ann = await app.signIn('apply-ann@app.test', 'Ann Rao')
  assert.equal((await apply(ann.cookie, WEB)).status, 422)
  assert.equal((await apply(ann.cookie, EMT, Buffer.from('not a pdf at all'))).status, 415)
  assert.equal((await apply(ann.cookie, '00000000-0000-7000-8000-000000000000')).status, 404)
  assert.equal(await app.prisma.feedJobApplication.count(), 0)
})

test('an application keeps the CV, is once per person per job, and HR reads the details and the CV (the view is logged)', async () => {
  const bob = await app.signIn('apply-bob@app.test', 'Bob Iyer')
  const first = await apply(bob.cookie, EMT)
  assert.equal(first.status, 200)
  assert.deepEqual(first.body, { applied: true })
  const again = await apply(bob.cookie, EMT, Buffer.from('%PDF-1.4 other'))
  assert.deepEqual(again.body, { applied: true, already: true })
  assert.equal(await app.prisma.feedJobApplication.count({ where: { user: { email: 'apply-bob@app.test' } } }), 1)
  assert.deepEqual((await bob.get('/feed-applications')).body.ids, [EMT])
  assert.equal((await app.signIn('apply-cat@app.test', 'Cat')).get && (await (await app.signIn('apply-cat2@app.test', 'Cat')).get('/feed-applications')).body.ids.length, 0)

  assert.equal((await bob.get('/hr/feed-applications')).status, 403) // not HR
  const owner = await app.signIn('owner@app.test', 'Owner')
  const list = await owner.get('/hr/feed-applications')
  assert.equal(list.status, 200)
  const row = list.body.items.find((i) => i.email === 'apply-bob@app.test')
  assert.equal(row.jobTitle, 'Sales Manager')
  assert.equal(row.name, 'Bob Iyer')
  assert.equal(row.hasCv, true)
  const cv = await fetch(`${app.base}/api/marketplace/hr/feed-applications/${row.id}/cv`, { headers: { cookie: owner.cookie } })
  assert.equal(cv.status, 200)
  assert.ok(Buffer.from(await cv.arrayBuffer()).subarray(0, 5).toString() === '%PDF-')
  assert.equal(await app.prisma.activityLog.count({ where: { entityType: 'feed_job_application', action: 'viewed' } }), 1)
  assert.equal((await fetch(`${app.base}/api/marketplace/hr/feed-applications/${row.id}/cv`, { headers: { cookie: bob.cookie } })).status, 403)
})

test('the application stays when the listing is purged', async () => {
  const dan = await app.signIn('apply-dan@app.test', 'Dan')
  await upsertFeedJobs(app.prisma, 'oneemt', [{ source: 'oneemt', sourceId: 'e-2', url: 'https://careers.oneemt.in/', title: 'Short Lived', company: 'EMT HR Solutions', description: 'x', locationText: null, country: 'India', remote: false, jobType: 'full_time', category: 'sales', sourceCategory: null, tags: [], salaryText: null, postedAt: new Date(), contentHash: 'g'.padEnd(64, '0') }])
  const id = (await app.prisma.feedJob.findFirst({ where: { sourceId: 'e-2' } })).id
  assert.equal((await apply(dan.cookie, id)).status, 200)
  await app.prisma.feedJob.delete({ where: { id } })
  const row = await app.prisma.feedJobApplication.findFirst({ where: { user: { email: 'apply-dan@app.test' } } })
  assert.equal(row.feedJobId, null)
  assert.equal(row.jobTitle, 'Short Lived')
})

test('the Dashboard lists the person\'s own applications, with the board never named, and a gone job as no longer listed', async () => {
  assert.equal((await fetch(`${app.base}/api/marketplace/me/feed-applications`)).status, 401)
  const eve = await app.signIn('apply-eve@app.test', 'Eve')
  assert.deepEqual((await eve.get('/me/feed-applications')).body.items, [])

  await upsertFeedJobs(app.prisma, 'oneemt', [{ source: 'oneemt', sourceId: 'e-3', url: 'https://careers.oneemt.in/', title: "EMT's Area Manager", company: 'EMT HR Solutions', description: 'x', locationText: null, country: 'India', remote: false, jobType: 'full_time', category: 'sales', sourceCategory: null, tags: [], salaryText: null, postedAt: new Date(), contentHash: 'h'.padEnd(64, '0') }])
  const gone = (await app.prisma.feedJob.findFirst({ where: { sourceId: 'e-3' } })).id
  assert.equal((await apply(eve.cookie, gone)).status, 200)
  await app.prisma.feedJob.delete({ where: { id: gone } })
  assert.equal((await apply(eve.cookie, EMT)).status, 200)

  const r = await eve.get('/me/feed-applications')
  assert.equal(r.status, 200)
  assert.equal(r.body.items.length, 2)
  const [live, old] = r.body.items // newest first
  assert.equal(live.jobId, EMT)
  assert.equal(live.listed, true)
  assert.equal(live.title, 'Sales Manager')
  assert.equal(old.jobId, null)
  assert.equal(old.listed, false)
  assert.ok(r.body.items.every((i) => i.company === 'Confidential Employer'))
  assert.ok(!JSON.stringify(r.body).match(/EMT/i), 'no board name, not even in a gone job\'s stored title')
  // Another person sees none of them.
  const fay = await app.signIn('apply-fay@app.test', 'Fay')
  assert.deepEqual((await fay.get('/me/feed-applications')).body.items, [])
})
