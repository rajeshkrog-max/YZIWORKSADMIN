import { useEffect } from 'react'
import { jobMetaDescription, jobPostingJsonLd } from '../../../netlify/lib/marketplace/jobSeo.js'

/** Title text for results pages, a description, and JobPosting data while a job page is open (scope 20). */
export function useJobSeo(job) {
  useEffect(() => {
    if (!job) return undefined
    const prevTitle = document.title
    document.title = `${job.title}${job.city ? ` in ${job.city}` : ''} · YZI Works`
    let meta = document.querySelector('meta[name="description"]')
    const created = !meta
    const prevDescription = meta?.getAttribute('content') ?? ''
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', jobMetaDescription(job))
    const ld = jobPostingJsonLd(job, { origin: window.location.origin })
    let script = null
    if (ld) {
      script = document.createElement('script')
      script.type = 'application/ld+json'
      script.id = 'job-posting-ld'
      script.textContent = JSON.stringify(ld).replace(/</g, '\\u003c')
      document.head.appendChild(script)
    }
    return () => {
      script?.remove()
      if (created) meta.remove()
      else meta.setAttribute('content', prevDescription)
      document.title = prevTitle
    }
  }, [job])
}
