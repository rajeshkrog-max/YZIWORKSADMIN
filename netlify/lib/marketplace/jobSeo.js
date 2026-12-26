// Search engine facts for a job page (scope 20, spec 0012 call 18). Pure and browser safe. What is said here
// is only what the public page already says: a masked company stays masked.
import { toGoogleEmploymentType, toGoogleUnitText } from './employmentType.js'

const MASK = '********'

/** A plain description for results pages, at most 155 characters. */
export function jobMetaDescription(job) {
  const place = job.workMode === 'remote' ? 'Remote' : job.city ?? ''
  const head = [job.engagementType?.label, place].filter(Boolean).join(' · ')
  const body = String(job.description ?? '').replace(/\s+/g, ' ').trim()
  const text = head ? `${head}. ${body}` : body
  return text.length <= 155 ? text : `${text.slice(0, 154).trimEnd()}…`
}

/**
 * schema.org JobPosting, or null when the job is expired (an expired job must not be advertised).
 * `origin` is the site address without a trailing slash.
 */
export function jobPostingJsonLd(job, { origin }) {
  if (!job || job.expired) return null
  const masked = !job.company || job.company === MASK
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    datePosted: job.publishedAt ? job.publishedAt.slice(0, 10) : undefined,
    validThrough: job.applyBy || undefined,
    employmentType: toGoogleEmploymentType(job.engagementType?.slug),
    hiringOrganization: { '@type': 'Organization', name: masked ? 'Confidential employer' : job.company },
    directApply: true,
    url: `${origin}/work/${job.ref}-${job.slug}`,
  }
  if (job.workMode === 'remote') {
    ld.jobLocationType = 'TELECOMMUTE'
    ld.applicantLocationRequirements = { '@type': 'Country', name: 'IN' }
  } else if (job.city) {
    ld.jobLocation = { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: job.city, addressCountry: 'IN' } }
  }
  const unit = toGoogleUnitText(job.pay?.unit)
  if (unit && (job.pay.minPaise != null || job.pay.maxPaise != null)) {
    ld.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: 'INR',
      value: {
        '@type': 'QuantitativeValue',
        ...(job.pay.minPaise != null ? { minValue: job.pay.minPaise / 100 } : {}),
        ...(job.pay.maxPaise != null ? { maxValue: job.pay.maxPaise / 100 } : {}),
        unitText: unit,
      },
    }
  }
  return JSON.parse(JSON.stringify(ld)) // drops the undefined fields
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** sitemap.xml for the pages worth indexing. pages: [{ path, lastmod? }]. */
export function sitemapXml(origin, pages) {
  const rows = pages.map((p) => `  <url><loc>${esc(origin + p.path)}</loc>${p.lastmod ? `<lastmod>${esc(p.lastmod)}</lastmod>` : ''}</url>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`
}
