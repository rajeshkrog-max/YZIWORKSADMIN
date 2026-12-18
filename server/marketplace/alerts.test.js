// Browser alerts (server/push.js and /hr/alerts): who may sign a device up, which hosts we post to,
// and that dead devices are dropped. No real push service is ever called.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { generateVAPIDKeys } from 'web-push'
import { startTestApp } from './testApp.js'
import { addDevice, cleanSubscription, devicesOf, sendPush } from '../push.js'

const dir = mkdtempSync(path.join(tmpdir(), 'push-'))
const keys = generateVAPIDKeys()
const sub = (name) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: 'BPublic'.padEnd(20, 'x'), auth: 'auth'.padEnd(10, 'x') } })
let app

before(async () => {
  process.env.SERA_DATA_DIR = dir
  process.env.VAPID_PUBLIC_KEY = keys.publicKey
  process.env.VAPID_PRIVATE_KEY = keys.privateKey
  app = await startTestApp()
})
after(async () => {
  await app.close()
  delete process.env.VAPID_PUBLIC_KEY
  delete process.env.VAPID_PRIVATE_KEY
  delete process.env.SERA_DATA_DIR
  rmSync(dir, { recursive: true, force: true })
})

test('only real push services are accepted', () => {
  assert.ok(cleanSubscription(sub('a')))
  assert.equal(cleanSubscription({ ...sub('a'), endpoint: 'http://fcm.googleapis.com/x' }), null, 'https only')
  assert.equal(cleanSubscription({ ...sub('a'), endpoint: 'https://169.254.169.254/latest' }), null, 'no internal addresses')
  assert.equal(cleanSubscription({ ...sub('a'), endpoint: 'https://fcm.googleapis.com.evil.test/x' }), null)
  assert.equal(cleanSubscription({ endpoint: sub('a').endpoint }), null, 'keys are needed')
})

test('a dead device is dropped and a live one counts as sent', async () => {
  addDevice('u1', sub('live'), 'Phone')
  addDevice('u1', sub('gone'), 'Old laptop')
  const seen = []
  const result = await sendPush({ title: 'Hello', body: 'Body' }, {
    send: async (s, payload) => {
      seen.push(JSON.parse(payload).title)
      if (s.endpoint.endsWith('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 })
    },
  })
  assert.deepEqual(result, { sent: 1, failed: 1 })
  assert.deepEqual(devicesOf('u1').map((d) => d.label), ['Phone'])
  assert.deepEqual(seen, ['Hello', 'Hello'])
})

test('only admins and owners can sign a device up, see the key or send a test', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  const hr = await app.signIn('hr@alerts.test', 'Hira')
  await owner.post('/hr/team', { email: 'hr@alerts.test', role: 'hr' })
  const cand = await app.candidate('cand@alerts.test')
  for (const who of [hr, cand]) {
    assert.ok([401, 403].includes((await who.get('/hr/alerts')).status))
    assert.ok([401, 403].includes((await who.post('/hr/alerts/subscribe', { subscription: sub('x') })).status))
    assert.ok([401, 403].includes((await who.post('/hr/alerts/test', {})).status))
  }
  const status = await owner.get('/hr/alerts')
  assert.equal(status.status, 200)
  assert.equal(status.body.publicKey, keys.publicKey)
  assert.equal(JSON.stringify(status.body).includes(keys.privateKey), false, 'the private key never leaves the server')
  assert.equal((await owner.post('/hr/alerts/subscribe', { subscription: { endpoint: 'https://evil.test/x', keys: sub('x').keys } })).status, 422)
  const ok = await owner.post('/hr/alerts/subscribe', { subscription: sub('mine'), label: 'My phone' })
  assert.equal(ok.status, 201)
  assert.equal(ok.body.devices.length, 1)
  const gone = await owner.post('/hr/alerts/unsubscribe', { endpoint: sub('mine').endpoint })
  assert.equal(gone.body.devices.length, 0)
})

test('with no keys set, alerts are off and sending does nothing', async () => {
  const pub = process.env.VAPID_PUBLIC_KEY
  delete process.env.VAPID_PUBLIC_KEY
  assert.deepEqual(await sendPush({ title: 'x' }, { send: async () => assert.fail('must not send') }), { sent: 0, failed: 0 })
  const owner = await app.signIn('owner@app.test', 'Owner')
  assert.equal((await owner.post('/hr/alerts/subscribe', { subscription: sub('z') })).status, 503)
  process.env.VAPID_PUBLIC_KEY = pub
})
