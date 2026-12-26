// A business reads its own JD into the requirement form (spec 0014): approved businesses only, never saved as a requirement,
// no other company named, and the same limits as the other AI calls. The model and storage are fakes.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

const objects = new Map()
const storage = { bucket: 'test', put: async (k, b) => void objects.set(k, Buffer.from(b)), get: async (k) => objects.get(k), remove: async (k) => void objects.delete(k) }
let modelCalls = 0
const model = async () => {
  modelCalls += 1
  return {
    title: 'Store cashier', companyName: 'Some Other Co', description: 'Billing at the counter.', responsibilities: 'Handle cash.', qualifications: 'Class 12.',
    engagementType: 'Full time', workMode: 'on_site', city: null, payMinRupees: 15000, payMaxRupees: 20000, payUnit: 'month', openings: 2,
    startDate: null, applyBy: null, durationValue: null, durationUnit: null, experienceMinYears: null, workHours: '9 to 6', perks: null, skills: [], notes: [],
  }
}

let app
before(async () => {
  app = await startTestApp({ llmCall: model, storage })
})
after(() => app.close())

const draft = (person, text) =>
  fetch(`${app.base}/api/marketplace/me/requirements/draft`, {
    method: 'POST',
    headers: { cookie: person.cookie, origin: 'http://localhost:5173', 'x-yzi-client': 'web', 'content-type': 'text/plain; charset=utf-8' },
    body: text,
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))

test('a guest and a business that is not approved cannot use it, and the model is not called', async () => {
  const guest = await fetch(`${app.base}/api/marketplace/me/requirements/draft`, { method: 'POST', headers: { origin: 'http://localhost:5173', 'x-yzi-client': 'web', 'content-type': 'text/plain' }, body: 'x' })
  assert.equal(guest.status, 401)
  const raj = await app.signIn('jd-raj@biz.test', 'Raj')
  await raj.post('/me/business', { name: 'JD Foods', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  const before = modelCalls
  const r = await draft(raj, 'Cashier needed at our store.')
  assert.deepEqual([r.status, r.body.error], [422, 'employer_not_approved'])
  assert.equal(modelCalls, before)
})

test('an approved business gets a form fill with no company name and nothing saved as a requirement', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  const raj = await app.signIn('jd-ok@biz.test', 'Raj')
  const { body } = await raj.post('/me/business', { name: 'JD Okay Foods', contactPhone: '9876543211', msg91Token: 'mock-otp' })
  const row = (await owner.get('/hr/employer-requests?status=pending')).body.items.find((e) => e.id === body.business.id)
  assert.equal((await owner.post(`/hr/employer-requests/${row.id}/status`, { version: row.version, to: 'approved' })).status, 200)

  const r = await draft(raj, 'Cashier needed at our store in Pune. Pay 15000 to 20000 a month.')
  assert.equal(r.status, 200)
  assert.equal(r.body.aiOk, true)
  assert.equal(r.body.draft.title, 'Store cashier')
  assert.equal(r.body.draft.payMinPaise, 1500000)
  assert.ok(!('companyName' in r.body.draft) && !('employerMatch' in r.body))
  assert.deepEqual(Object.keys(r.body.matches).sort(), ['cityNew', 'cityTagId', 'typeTagId'])
  assert.equal((await raj.get('/me/requirements')).body.items?.length ?? 0, 0, 'reading a JD does not send a requirement')
})
