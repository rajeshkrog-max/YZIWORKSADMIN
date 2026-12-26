import { useEffect } from 'react'
import { DEFAULT_SEO } from '../config/seo'

function upsertMeta(attr, name, content) {
  const selector = `meta[${attr}="${name}"]`
  let el = document.head.querySelector(selector)
  const existed = Boolean(el)
  const prev = el?.getAttribute('content') ?? null
  if (content == null) {
    if (el) el.remove()
    return () => {
      if (existed && prev != null) {
        const restored = document.createElement('meta')
        restored.setAttribute(attr, name)
        restored.setAttribute('content', prev)
        document.head.appendChild(restored)
      }
    }
  }
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, name)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
  return () => {
    if (!existed) el.remove()
    else if (prev != null) el.setAttribute('content', prev)
  }
}

function upsertLink(rel, href) {
  const selector = `link[rel="${rel}"]`
  let el = document.head.querySelector(selector)
  const existed = Boolean(el)
  const prev = el?.getAttribute('href') ?? null
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', rel)
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
  return () => {
    if (!existed) el.remove()
    else if (prev != null) el.setAttribute('href', prev)
  }
}

/** Shared DOM metadata helper used by both usePageSeo and useJobSeo. Returns a cleanup function. */
export function applyHeadSeo({ title, description, canonical, ogType = 'website', robots = null, jsonLd = null, ldId = 'page-seo-ld' }) {
  const cleanups = []
  const prevTitle = document.title
  if (title) document.title = title
  cleanups.push(() => {
    document.title = prevTitle
  })

  if (description != null) {
    cleanups.push(upsertMeta('name', 'description', description))
    cleanups.push(upsertMeta('property', 'og:description', description))
    cleanups.push(upsertMeta('name', 'twitter:description', description))
  }
  if (title) {
    cleanups.push(upsertMeta('property', 'og:title', title))
    cleanups.push(upsertMeta('name', 'twitter:title', title))
  }
  if (canonical) {
    cleanups.push(upsertLink('canonical', canonical))
    cleanups.push(upsertMeta('property', 'og:url', canonical))
  }
  if (ogType) {
    cleanups.push(upsertMeta('property', 'og:type', ogType))
  }
  cleanups.push(upsertMeta('name', 'robots', robots))

  const scripts = []
  if (jsonLd) {
    const items = Array.isArray(jsonLd) ? jsonLd : [jsonLd]
    items.forEach((item, idx) => {
      const script = document.createElement('script')
      script.type = 'application/ld+json'
      script.id = items.length === 1 ? ldId : `${ldId}-${idx}`
      script.textContent = JSON.stringify(item).replace(/</g, '\\u003c')
      document.head.appendChild(script)
      scripts.push(script)
    })
  }

  return () => {
    scripts.forEach((s) => s.remove())
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]()
  }
}

/** Applies per-route SEO metadata on mount and restores the previous head state on unmount. */
export function usePageSeo(seo) {
  const title = seo?.title ?? DEFAULT_SEO.title
  const description = seo?.description ?? DEFAULT_SEO.description
  const canonical = seo?.canonical ?? DEFAULT_SEO.canonical
  const ogType = seo?.ogType ?? DEFAULT_SEO.ogType
  const robots = seo?.robots ?? null
  const jsonLd = seo?.jsonLd ?? null

  useEffect(
    () => applyHeadSeo({ title, description, canonical, ogType, robots, jsonLd }),
    [title, description, canonical, ogType, robots, jsonLd],
  )
}
