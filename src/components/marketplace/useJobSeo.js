import { useEffect } from 'react'
import { jobMetaDescription, jobPostingJsonLd } from '../../../netlify/lib/marketplace/jobSeo.js'
import { applyHeadSeo } from '../../hooks/usePageSeo.js'

/** Title, description, canonical, OG/Twitter tags, and JobPosting JSON-LD while a job page is open (scope 20). */
export function useJobSeo(job) {
  useEffect(() => {
    if (!job) return undefined
    const origin = window.location.origin
    const canonical = `${origin}/work/${job.ref}-${job.slug}`
    return applyHeadSeo({
      title: `${job.title}${job.city ? ` in ${job.city}` : ''} · YZI Works`,
      description: jobMetaDescription(job),
      canonical,
      ogType: 'article',
      jsonLd: jobPostingJsonLd(job, { origin }),
      ldId: 'job-posting-ld',
    })
  }, [job])
}
