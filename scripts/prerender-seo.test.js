import test from 'node:test'
import assert from 'node:assert/strict'
import { injectRouteSeo } from './prerender-seo.mjs'
import { PUBLIC_ROUTES_SEO } from '../src/config/seo.js'

const BASE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta name="description" content="Default desc" />
    <link rel="canonical" href="https://yziworks.com/" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://yziworks.com/" />
    <meta property="og:title" content="Default title" />
    <meta property="og:description" content="Default desc" />
    <meta name="twitter:title" content="Default title" />
    <meta name="twitter:description" content="Default desc" />
    <title>Default title</title>
  </head>
  <body><div id="root"></div></body>
</html>`

test('injectRouteSeo rewrites metadata, canonical, OG/Twitter tags, and appends JSON-LD', () => {
  const html = injectRouteSeo(BASE_HTML, PUBLIC_ROUTES_SEO['/meet-sera'])
  assert.match(html, /<title>Meet AI Sera — Resume Review &amp; Voice Interview \| YZI Works<\/title>/)
  assert.match(html, /<link rel="canonical" href="https:\/\/yziworks\.com\/meet-sera" \/>/)
  assert.match(html, /<meta property="og:url" content="https:\/\/yziworks\.com\/meet-sera" \/>/)
  assert.match(html, /"@type":"FAQPage"/)
  assert.match(html, /"@type":"Service"/)
  assert.ok(!html.includes('Default title'))
  assert.ok(!html.includes('Default desc'))
})

test('every public route SEO entry has a concise description, unique canonical, and valid file name', () => {
  const seenCanonicals = new Set()
  const seenFiles = new Set()
  for (const [route, seo] of Object.entries(PUBLIC_ROUTES_SEO)) {
    assert.ok(seo.file.endsWith('.html'), `${route} file must end with .html`)
    assert.ok(!seenFiles.has(seo.file), `duplicate file ${seo.file}`)
    seenFiles.add(seo.file)
    assert.ok(seo.title.length >= 15 && seo.title.length <= 70, `${route} title length ${seo.title.length}`)
    assert.ok(seo.description.length >= 80 && seo.description.length <= 165, `${route} description length ${seo.description.length}`)
    assert.ok(seo.canonical.startsWith('https://yziworks.com/'), `${route} canonical ${seo.canonical}`)
    assert.ok(!seenCanonicals.has(seo.canonical), `duplicate canonical ${seo.canonical}`)
    seenCanonicals.add(seo.canonical)
  }
})
