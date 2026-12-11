// Usage counts: admin only, counted from our own tables per India day (spec 0012 call 19).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

let app
before(async () => {
  app = await startTestApp()
})
after(() => app.close())

test('counts today’s sign ups and profiles, and only admins may read them', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  await app.candidate('u1@usage.test')
  await app.candidate('u2@usage.test')
  const hr = await app.signIn('hr@usage.test')
  await owner.post('/hr/team', { email: 'hr@usage.test', role: 'hr' })

  const r = await owner.get('/hr/usage?days=7')
  assert.equal(r.status, 200)
  assert.equal(r.body.days.length, 7)
  const by = Object.fromEntries(r.body.series.map((s) => [s.key, s]))
  assert.ok(by.signUps.total >= 4)
  assert.equal(by.profiles.total, 2)
  assert.equal(by.applications.total, 0)
  assert.ok(by.signUps.values.every((v) => Number.isInteger(v)))
  assert.equal(by.signUps.values.length, 7)
  assert.equal((await owner.get('/hr/usage?days=0')).status, 422)
  assert.equal((await hr.get('/hr/usage')).status, 403)
  assert.equal((await app.guest('/hr/usage')).status, 401)
  assert.ok(!JSON.stringify(r.body).includes('@'), 'no emails or names in the numbers')
})
