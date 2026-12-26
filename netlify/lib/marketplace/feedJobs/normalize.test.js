// The job board normalisers (spec 0016) against small saved samples of each board's real answer (22 Dec 2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { CATEGORY_KEYS, categoryOf } from './categories.js'
import { NORMALISERS, JOB_TYPES, SOURCE_KEYS, withoutBoardName, fromArbeitnow, fromFreelancer, fromOneemt, fromRemotive, jobTypeOf, safeUrl } from './normalize.js'
import { CAMPUS_JOBS } from './campusJobs.js'
import { countryOf } from './places.js'
import { htmlToText, oneLine } from './text.js'

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
const load = (name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
const NOW = Date.UTC(2026, 11, 22, 12, 0, 0)

test('every sample from every board becomes a valid job', () => {
  const samples = {
    remotive: load('remotive.json').jobs,
    arbeitnow: load('arbeitnow.json').data,
    oneemt: load('oneemt.json').data,
    freelancer: load('freelancer.json').result.projects,
    campus: CAMPUS_JOBS,
  }
  assert.deepEqual(Object.keys(samples).sort(), [...SOURCE_KEYS].sort())
  for (const [source, rows] of Object.entries(samples)) {
    for (const raw of rows) {
      const job = NORMALISERS[source](raw, NOW)
      assert.ok(job, `${source} ${raw.id ?? raw.slug}`)
      assert.equal(job.source, source)
      assert.ok(job.url.startsWith('https://'))
      assert.ok(job.title && job.description && job.contentHash.length === 64)
      assert.ok(CATEGORY_KEYS.includes(job.category))
      assert.ok(job.jobType === null || JOB_TYPES.includes(job.jobType))
      assert.ok(!/[<>]/.test(job.description.replace(/<-|->/g, '')) || !/<\/?[a-z][^>]*>/i.test(job.description), 'no HTML left')
      assert.ok(job.description.length <= 6000 && job.title.length <= 200)
      assert.ok(job.postedAt instanceof Date && job.postedAt.getTime() <= NOW + 25 * 3600 * 1000)
    }
  }
})

test('Remotive: remote, credited link on its own domain, several countries means no single country', () => {
  const job = fromRemotive(load('remotive.json').jobs[0], NOW)
  assert.equal(job.remote, true)
  assert.match(job.url, /^https:\/\/remotive\.com\//)
  assert.equal(job.country, null)
  assert.equal(job.category, 'software')
  assert.equal(job.jobType, 'full_time')
})

test('Arbeitnow: a German city with no country named is in Germany, working students are internships', () => {
  const job = fromArbeitnow(load('arbeitnow.json').data[0], NOW)
  assert.equal(job.country, 'Germany')
  assert.equal(job.jobType, 'internship')
  assert.equal(job.category, 'hr')
  assert.equal(job.postedAt.getTime(), load('arbeitnow.json').data[0].created_at * 1000)
})

test('EMT: only open jobs, Indian time, the job code is kept once as a tag, links to their careers page', () => {
  const rows = load('oneemt.json').data
  const job = fromOneemt(rows[0], NOW)
  assert.equal(job.company, 'EMT HR Solutions')
  assert.equal(job.url, 'https://careers.oneemt.in/')
  assert.deepEqual(job.tags, ['Job code 85'])
  assert.doesNotMatch(job.description, /Job code/i)
  assert.equal(job.postedAt.toISOString(), '2026-12-15T15:14:51.000Z') // 20:44:51 IST
  assert.equal(job.country, 'Japan')
  assert.equal(fromOneemt({ ...rows[0], status: 'closed' }, NOW), null)
})

test('Freelancer: public open projects only, the link is built from its own path, freelance type, budget shown', () => {
  const raw = load('freelancer.json').result.projects[0]
  const job = fromFreelancer(raw, NOW)
  assert.equal(job.jobType, 'freelance')
  assert.match(job.url, /^https:\/\/www\.freelancer\.com\/projects\//)
  assert.match(job.salaryText, /3000/)
  assert.equal(fromFreelancer({ ...raw, nonpublic: true }, NOW), null)
  assert.equal(fromFreelancer({ ...raw, deleted: true }, NOW), null)
  assert.equal(fromFreelancer({ ...raw, frontend_project_status: 'closed' }, NOW), null)
})

test('a link off the board, a plain http link, no title, no date or junk input is refused without throwing', () => {
  const ok = load('remotive.json').jobs[0]
  assert.equal(fromRemotive({ ...ok, url: 'https://evil.example/job' }, NOW), null)
  assert.equal(fromRemotive({ ...ok, url: 'http://remotive.com/remote-jobs/x' }, NOW), null)
  assert.equal(fromRemotive({ ...ok, url: 'javascript:alert(1)' }, NOW), null)
  assert.equal(fromRemotive({ ...ok, title: '   ' }, NOW), null)
  assert.equal(fromRemotive({ ...ok, publication_date: 'not a date' }, NOW), null)
  for (const junk of [null, undefined, 5, 'x', [], {}]) for (const fn of Object.values(NORMALISERS)) assert.equal(fn(junk, NOW), null)
  assert.equal(safeUrl('remotive', 'https://remotive.com.evil.example/x'), null)
  assert.equal(safeUrl('remotive', 'https://sub.remotive.com/x#frag'), 'https://sub.remotive.com/x')
  assert.equal(safeUrl('arbeitnow', 'https://www.arbeitnow.co.uk/jobs/companies/x/y-1'), 'https://www.arbeitnow.co.uk/jobs/companies/x/y-1') // their country sites
})

test('a date in the future is clamped to a day ahead, never trusted', () => {
  const ok = load('arbeitnow.json').data[0]
  const job = fromArbeitnow({ ...ok, created_at: Math.floor(NOW / 1000) + 90 * 24 * 3600 }, NOW)
  assert.equal(job.postedAt.getTime(), NOW + 24 * 3600 * 1000)
})

test('htmlToText turns markup into readable text and never leaves tags or scripts', () => {
  const html = '<h2>About</h2><p>We build &amp; ship <b>fast</b>.</p><ul><li>One</li><li>Two &nbsp;items</li></ul><script>alert(1)</script><p>Done&amp;nbsp;now</p><!-- x -->'
  const text = htmlToText(html)
  assert.equal(text, 'About\n\nWe build & ship fast .\n\n- One\n- Two items\n\nDone now')
  assert.ok(!/[<>]|alert/.test(text))
  assert.equal(htmlToText('x'.repeat(7000)).length, 6000)
  assert.equal(htmlToText(null), '')
  assert.equal(oneLine('  a\n\t b <i>c</i>  '), 'a b c')
})

test('job types, categories and countries', () => {
  assert.equal(jobTypeOf('Teilzeit'), 'part_time')
  assert.equal(jobTypeOf(['Werkstudent']), 'internship')
  assert.equal(jobTypeOf('Full Time (Mon-Sat)'), 'full_time')
  assert.equal(jobTypeOf(''), null)
  assert.equal(jobTypeOf('Something'), 'other')
  assert.equal(categoryOf({ sourceCategory: 'Customer Service' }), 'support')
  assert.equal(categoryOf({ sourceCategory: 'All others', title: 'Senior Python Developer' }), 'software')
  assert.equal(categoryOf({ title: 'Manager Sales / Sales Manager (IT software)' }), 'marketing')
  assert.equal(categoryOf({ title: 'Gardener' }), 'other')
  assert.equal(countryOf('Bengaluru, Karnataka'), 'India')
  assert.equal(countryOf('Mumbai or Remote (India)'), 'India')
  assert.equal(countryOf('USA, Canada, Europe'), null)
  assert.equal(countryOf('Berlin', 'Germany'), 'Germany')
})

test('campus posts: each is a direct company job page, India, full time or internship, and none is repeated', () => {
  const jobs = CAMPUS_JOBS.map((raw) => NORMALISERS.campus(raw, NOW))
  assert.ok(jobs.every(Boolean))
  assert.equal(new Set(CAMPUS_JOBS.map((j) => j.url)).size, CAMPUS_JOBS.length)
  assert.equal(new Set(CAMPUS_JOBS.map((j) => j.id)).size, CAMPUS_JOBS.length)
  for (const j of jobs) {
    assert.equal(j.country, 'India')
    assert.ok(['full_time', 'internship'].includes(j.jobType), `${j.sourceId} jobType=${j.jobType}`)
    assert.ok(j.company)
  }
  assert.equal(NORMALISERS.campus({ ...CAMPUS_JOBS[0], url: 'https://evil.example/genpact.com' }, NOW), null)
})

test('withoutBoardName: no form of the recruiter board name is left in a listing text', () => {
  const out = withoutBoardName("EMT HR Solutions is hiring. In-house role (EMT\u2019s own team, EMT's clients). EMT job code: 12. Apply at careers.oneemt.in or ask EMT.")
  assert.ok(!/emt/i.test(out), out)
  assert.match(out, /job code: 12/)
})
