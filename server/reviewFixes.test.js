// Fixes from the 5 Dec 2026 review that need no database.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMarketplaceHandler } from './marketplace.js'
import { safeNext } from '../src/components/marketplace/safeNext.js'

test('safeNext only ever returns a path on this site', () => {
  assert.equal(safeNext('/jobs/1001-cashier?x=1#top'), '/jobs/1001-cashier?x=1#top')
  for (const bad of ['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '/jobs\r', 'https://evil.example', '', null]) {
    assert.equal(safeNext(bad), '/dashboard', JSON.stringify(bad))
  }
})

test('a broken %-escape in a marketplace path is answered, not left hanging', async () => {
  const handler = createMarketplaceHandler({ db: { getClient: async () => ({}) }, sendJson: (res, status, body) => Object.assign(res, { status, body }), env: {} })
  const res = {}
  await handler({ method: 'GET', headers: {}, url: '/api/marketplace/jobs/%E0%A4%A' }, res, '/api/marketplace/jobs/%E0%A4%A')
  assert.equal(res.status, 404)
})
