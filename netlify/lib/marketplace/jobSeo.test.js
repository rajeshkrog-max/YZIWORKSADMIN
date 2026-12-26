import test from 'node:test'
import assert from 'node:assert/strict'
import { jobMetaDescription, jobPostingJsonLd, sitemapXml } from './jobSeo.js'

const job = {
  ref: 1001, slug: 'biller-pune', title: 'Biller', company: 'Acme Works', engagementType: { slug: 'part_time', label: 'Part time' }, city: 'Pune',
  workMode: 'on_site', pay: { minPaise: 1800000, maxPaise: 2200000, unit: 'month' }, applyBy: '2027-02-01', publishedAt: '2026-12-01T05:00:00.000Z',
  expired: false, description: 'Prepare bills.',
}

test('a live job becomes a JobPosting with the fields Google wants', () => {
  const ld = jobPostingJsonLd(job, { origin: 'https://yziworks.com' })
  assert.equal(ld['@type'], 'JobPosting')
  assert.equal(ld.employmentType, 'PART_TIME')
  assert.equal(ld.url, 'https://yziworks.com/work/1001-biller-pune')
  assert.equal(ld.datePosted, '2026-12-01')
  assert.equal(ld.validThrough, '2027-02-01')
  assert.deepEqual(ld.baseSalary.value, { '@type': 'QuantitativeValue', minValue: 18000, maxValue: 22000, unitText: 'MONTH' })
  assert.equal(ld.jobLocation.address.addressLocality, 'Pune')
})

test('a masked company stays masked and an expired job is not advertised', () => {
  const masked = jobPostingJsonLd({ ...job, company: '********' }, { origin: 'https://x.test' })
  assert.equal(masked.hiringOrganization.name, 'Confidential employer')
  assert.ok(!JSON.stringify(masked).includes('Acme'))
  assert.equal(jobPostingJsonLd({ ...job, expired: true }, { origin: 'https://x.test' }), null)
})

test('remote jobs say telecommute; project pay has no salary unit', () => {
  const ld = jobPostingJsonLd({ ...job, workMode: 'remote', pay: { minPaise: 500000, maxPaise: null, unit: 'project' } }, { origin: 'https://x.test' })
  assert.equal(ld.jobLocationType, 'TELECOMMUTE')
  assert.equal(ld.baseSalary, undefined)
  assert.equal(ld.jobLocation, undefined)
})

test('the description is short, plain and starts with the kind and place', () => {
  assert.equal(jobMetaDescription(job), 'Part time · Pune. Prepare bills.')
  assert.ok(jobMetaDescription({ ...job, description: 'x'.repeat(400) }).length <= 155)
})

test('the sitemap escapes addresses', () => {
  const xml = sitemapXml('https://yziworks.com', [{ path: '/work' }, { path: '/work/1-a&b', lastmod: '2026-12-01' }])
  assert.match(xml, /<loc>https:\/\/yziworks\.com\/work<\/loc>/)
  assert.match(xml, /1-a&amp;b<\/loc><lastmod>2026-12-01</)
})
