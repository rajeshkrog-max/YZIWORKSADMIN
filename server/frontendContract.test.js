// The contract between the browser and the backend: every endpoint the frontend calls
// (found by scanning src/) must have a route in the server. Fails the moment someone adds a
// fetch to a path the backend does not serve. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { frontendEndpoints } from '../scripts/frontendEndpoints.mjs'
import { FORM_ROUTES, matchFormRoute } from './formEndpoints.js'
import { ROUTE_FORMS } from '../netlify/lib/fields/routes.js'
import { MARKETPLACE_ROUTES } from './marketplace.js'

const serverSource = await fs.readFile(fileURLToPath(new URL('./index.js', import.meta.url)), 'utf8')

test('contract: the scan finds the frontend endpoints', async () => {
  const endpoints = await frontendEndpoints()
  assert.ok(endpoints.length >= 15, `expected the Sera and form endpoints, found ${endpoints.length}`)
})

test('contract: every endpoint the frontend calls is served by the backend', async () => {
  const missing = []
  for (const { path: endpoint, files } of await frontendEndpoints()) {
    // Marketplace routes live in server/marketplace/routes.js (spec 0007), matched by path or pattern.
    const marketplace = MARKETPLACE_ROUTES.some((r) => r.path === endpoint || r.pattern?.test(endpoint))
    const served = marketplace || matchFormRoute(endpoint) !== null || serverSource.includes(`pathname === '${endpoint}'`)
    if (!served) missing.push(`${endpoint} (called from ${files.join(', ')})`)
  }
  assert.deepEqual(missing, [], 'the frontend calls endpoints the backend does not serve')
})

// Spec 0020: every write route is in the field map (netlify/lib/fields/routes.js) with its form schema, or with
// the reason it has no typed field. A new form route cannot ship without that decision.

const SAMPLE = { ':uuid': '0190aaaa-bbbb-7ccc-8ddd-eeeeffff0000', ':ref': '12', ':slug': '12-sales-executive' }
const sample = (p) => p.replace(/:uuid|:ref|:slug/g, (m) => SAMPLE[m])
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

test('contract: every marketplace write route is in the field map, and the map has no stale entry', () => {
  const keys = Object.keys(ROUTE_FORMS).filter((k) => k.split(' ')[1].startsWith('/api/marketplace/'))
  const missing = []
  const used = new Set()
  for (const route of MARKETPLACE_ROUTES.filter((r) => WRITES.has(r.method))) {
    const key = keys.find((k) => {
      const [method, p] = k.split(' ')
      return method === route.method && (route.path ? route.path === p : route.pattern.test(sample(p)))
    })
    if (key) used.add(key)
    else missing.push(`${route.method} ${route.path ?? route.pattern}`)
  }
  assert.deepEqual(missing, [], 'write routes with no entry in netlify/lib/fields/routes.js')
  assert.deepEqual(keys.filter((k) => !used.has(k)), [], 'field map entries that match no route')
})

test('contract: the website forms and Sera sign in routes are in the field map', () => {
  for (const name of Object.keys(FORM_ROUTES)) assert.ok(ROUTE_FORMS[`POST ${name}`], `website form route ${name}`)
  for (const key of Object.keys(ROUTE_FORMS).filter((k) => k.includes(' /api/sera/'))) {
    assert.ok(serverSource.includes(`pathname === '${key.split(' ')[1]}'`), `${key} is served by server/index.js`)
  }
  for (const [key, form] of Object.entries(ROUTE_FORMS)) {
    assert.ok(form.none ? typeof form.none === 'string' && form.none.length > 3 : typeof form.safeParse === 'function', `${key}: a schema or a reason`)
  }
})
