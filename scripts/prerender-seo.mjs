// Generates per-route static HTML shells in dist/seo/*.html from dist/index.html using src/config/seo.js.
// Apache (ops/apache/020-yziworks.conf) serves the matching file for each public route with HTTP 200 and no
// trailing-slash redirect, so non-JS crawlers and link previews receive accurate canonical, title, description,
// Open Graph, Twitter, and JSON-LD tags immediately.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLIC_ROUTES_SEO } from '../src/config/seo.js'

const escapeAttr = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function injectRouteSeo(baseHtml, seo) {
  let html = baseHtml
  const title = escapeHtml(seo.title)
  const desc = escapeAttr(seo.description)
  const canonical = escapeAttr(seo.canonical)
  const ogType = escapeAttr(seo.ogType || 'website')

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${desc}" />`,
  )
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${canonical}" />`,
  )
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${ogType}" />`,
  )
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${canonical}" />`,
  )
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeAttr(seo.title)}" />`,
  )
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${desc}" />`,
  )
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeAttr(seo.title)}" />`,
  )
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${desc}" />`,
  )

  const extra = []
  if (seo.robots) {
    extra.push(`<meta name="robots" content="${escapeAttr(seo.robots)}" />`)
  }
  if (seo.jsonLd) {
    const items = Array.isArray(seo.jsonLd) ? seo.jsonLd : [seo.jsonLd]
    for (const item of items) {
      extra.push(`<script type="application/ld+json">${JSON.stringify(item).replace(/</g, '\\u003c')}</script>`)
    }
  }
  if (extra.length) {
    html = html.replace('</head>', `    ${extra.join('\n    ')}\n  </head>`)
  }
  return html
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const distDir = path.join(root, 'dist')
  const seoDir = path.join(distDir, 'seo')
  const baseHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf8')
  await fs.mkdir(seoDir, { recursive: true })
  const entries = Object.entries(PUBLIC_ROUTES_SEO)
  for (const [, seo] of entries) {
    const out = injectRouteSeo(baseHtml, seo)
    await fs.writeFile(path.join(seoDir, seo.file), out, 'utf8')
  }
  console.log(`[prerender-seo] wrote ${entries.length} route HTML files to dist/seo/`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[prerender-seo] failed:', err)
    process.exit(1)
  })
}
