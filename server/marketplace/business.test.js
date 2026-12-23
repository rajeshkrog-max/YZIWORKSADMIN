// A business signs up, an admin approves it, and approval opens the business only (spec 0012 calls 6 to 8, 12).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { signUpBusiness } from '../db/businesses.js'
import { QUESTION_SETS } from '../../netlify/lib/marketplace/assessment.js'

let app
before(async () => {
  app = await startTestApp({ llmCall: async () => ({ score: 64, tips: ['Be specific.', 'Name the pay.', 'Say who guides.'] }) })
})
after(() => app.close())

const SHOP = { name: 'Sharma Traders', contactName: 'Mr Sharma', contactPhone: '9876543210', msg91Token: 'mock-otp' }

test('a business signs up as pending, once, and approval is shown in /me', async () => {
  const sharma = await app.signIn('sharma@biz.test', 'Sharma')
  assert.equal((await sharma.get('/me')).body.user.employer, null)
  const made = await sharma.post('/me/business', SHOP)
  assert.equal(made.status, 201)
  assert.deepEqual([made.body.business.name, made.body.business.approvalStatus, made.body.business.role], ['Sharma Traders', 'pending', 'owner'])
  assert.equal((await sharma.get('/me')).body.user.employer.status, 'pending')

  const again = await sharma.post('/me/business', { name: 'Another Shop', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  assert.deepEqual([again.status, again.body.error], [409, 'already_has_business'])
  assert.equal((await app.guest('/me/business')).status, 401)
  assert.equal((await sharma.post('/me/business', {})).status, 409)
})

test('spec 0013 AC-4: a business needs an Indian mobile number proven by a WhatsApp code; the account\'s own number needs none', async () => {
  const kim = await app.signIn('kim@biz.test', 'Kim')
  const noPhone = await kim.post('/me/business', { name: 'Kim Foods' })
  assert.deepEqual([noPhone.status, noPhone.body.error, noPhone.body.field], [422, 'invalid', 'contactPhone'])
  const bad = await kim.post('/me/business', { name: 'Kim Foods', contactPhone: '12345', msg91Token: 'mock-otp' })
  assert.deepEqual([bad.status, bad.body.error], [422, 'invalid'])
  const noCode = await kim.post('/me/business', { name: 'Kim Foods', contactPhone: '9811111111' })
  assert.deepEqual([noCode.status, noCode.body.error], [422, 'phone_not_verified'])
  const wrongCode = await kim.post('/me/business', { name: 'Kim Foods', contactPhone: '9811111111', msg91Token: 'not-a-real-token' })
  assert.equal(wrongCode.status === 422 || wrongCode.status === 503, true)
  assert.equal(await app.prisma.employer.count({ where: { name: 'Kim Foods' } }), 0, 'a refused sign up writes nothing')
  const ok = await kim.post('/me/business', { name: 'Kim Foods', contactPhone: '98111 11111', msg91Token: 'mock-otp' })
  assert.equal(ok.status, 201)
  assert.equal(ok.body.business.contactPhone, '+919811111111')

  // The account's own confirmed number needs no new code.
  const lee = await app.signIn('lee@biz.test', 'Lee')
  await app.prisma.user.update({ where: { id: lee.id }, data: { phone: '+919822222222' } })
  const own = await lee.post('/me/business', { name: 'Lee Stores', contactPhone: '9822222222' })
  assert.equal(own.status, 201)
})

test('spec 0013 AC-5: changing a business number needs a code; other edits and an unchanged number do not', async () => {
  const ora = await app.signIn('ora@biz.test', 'Ora')
  const made = await ora.post('/me/business', { name: 'Ora Textiles', contactPhone: '9833333333', msg91Token: 'mock-otp' })
  const v = made.body.business.version
  const same = await ora.put('/me/business', { version: v, data: { contactName: 'Ora', contactPhone: made.body.business.contactPhone } })
  assert.equal(same.status, 200)
  const noCode = await ora.put('/me/business', { version: same.body.business.version, data: { contactPhone: '9844444444' } })
  assert.deepEqual([noCode.status, noCode.body.error], [422, 'phone_not_verified'])
  const blank = await ora.put('/me/business', { version: same.body.business.version, data: { contactPhone: '' } })
  assert.deepEqual([blank.status, blank.body.error], [422, 'invalid'])
  const changed = await ora.put('/me/business', { version: same.body.business.version, data: { contactPhone: '9844444444', msg91Token: 'mock-otp' } })
  assert.equal(changed.status, 200)
  assert.equal(changed.body.business.contactPhone, '+919844444444')
})

test('spec 0013 AC-6: /me tells the menus whether the account has a job seeker profile', async () => {
  const zed = await app.signIn('zed@biz.test', 'Zed')
  assert.equal((await zed.get('/me')).body.user.hasProfile, false)
  await zed.post('/me/business', { name: 'Zed Works', contactPhone: '9855555555', msg91Token: 'mock-otp' })
  const me = (await zed.get('/me')).body.user
  assert.deepEqual([me.hasProfile, me.employer.name], [false, 'Zed Works'])
})

test('22 Dec 2026: Google is not required to sign a business up; the confirmed WhatsApp number is the proof', async () => {
  const user = await app.signIn('typed@biz.test')
  const business = await signUpBusiness(app.prisma, { userId: user.id, emailVerified: false, employerIds: [] }, { name: 'Typed Traders', contactPhone: '9876543211' })
  assert.equal(business.approvalStatus, 'pending')
  // A second business for the same person is still refused.
  await assert.rejects(
    signUpBusiness(app.prisma, { userId: user.id, emailVerified: false, employerIds: [business.id] }, { ...SHOP, name: 'Another Shop' }),
    (e) => e.body?.error === 'already_has_business',
  )
})

test('a name already on file is never linked to: HR made companies and other sign ups both answer name_taken', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  await app.prisma.employer.create({ data: { name: 'Acme Works', maskedLabel: 'A company', approvalStatus: 'approved' } })
  const eve = await app.signIn('eve@biz.test')
  const taken = await eve.post('/me/business', { name: '  acme   WORKS ', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  assert.deepEqual([taken.status, taken.body.error], [409, 'name_taken'])
  assert.equal(await app.prisma.employerMember.count({ where: { userId: eve.id } }), 0)
  const dup = await eve.post('/me/business', { name: 'sharma traders', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  assert.equal(dup.body.error, 'name_taken')
  assert.ok(owner.id)
})

test('only admins see the queue and decide; a rejection needs a reason; approval opens the business', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  const raj = await app.signIn('raj@biz.test', 'Raj')
  const { body } = await raj.post('/me/business', { name: 'Raj Foods', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  const id = body.business.id

  // Nobody below admin reaches the queue: a candidate, and HR without the admin role.
  assert.equal((await raj.get('/hr/employer-requests')).status, 403)
  const hr = await app.signIn('hr@biz.test', 'Hira')
  assert.equal((await owner.post('/hr/team', { email: 'hr@biz.test', role: 'hr' })).status, 201)
  assert.equal((await hr.get('/hr/employer-requests')).status, 403)
  assert.equal((await hr.post(`/hr/employer-requests/${id}/status`, { version: 1, to: 'approved' })).status, 403)

  const queue = await owner.get('/hr/employer-requests?status=pending')
  assert.equal(queue.status, 200)
  const row = queue.body.items.find((e) => e.id === id)
  assert.deepEqual([row.name, row.owner.email], ['Raj Foods', 'raj@biz.test'])

  // Before approval the business cannot take the business check.
  assert.equal((await raj.get('/me/assessment?kind=employer')).body.error, 'employer_not_approved')

  const noReason = await owner.post(`/hr/employer-requests/${id}/status`, { version: row.version, to: 'rejected' })
  assert.equal(noReason.status, 422)
  const approved = await owner.post(`/hr/employer-requests/${id}/status`, { version: row.version, to: 'approved' })
  assert.equal(approved.status, 200)
  assert.equal(approved.body.employer.approvalStatus, 'approved')
  assert.equal((await raj.get('/me')).body.user.employer.status, 'approved')

  // Approved: the business check works, with the business questions, and is logged to the business.
  const page = await raj.get('/me/assessment?kind=employer')
  assert.equal(page.status, 200)
  assert.deepEqual(page.body.questions, QUESTION_SETS.employer.questions)
  // 22 Dec 2026 (spec 0014): eleven choices and one written answer; the browser never gets the points.
  assert.deepEqual(page.body.items.map((i) => i.type), [...Array(11).fill('choice'), 'text'])
  assert.ok(page.body.items.every((i) => i.type === 'text' || (i.options.every((o) => typeof o === 'string') && !('tip' in i))))
  const best = QUESTION_SETS.employer.items.map((item) => (item.type === 'choice' ? item.options.findIndex((o) => o.points === 3) : 'A clear answer about the person.'))
  assert.equal((await raj.post('/me/assessment', { kind: 'employer', answers: best.map((a) => (typeof a === 'number' ? 99 : a)) })).status, 422, 'an option that does not exist is refused')
  const done = await raj.post('/me/assessment', { kind: 'employer', answers: best })
  assert.equal(done.status, 200)
  assert.equal(done.body.attempt.score, 93, 'all best choices (80) plus the model score 64 at one fifth (12.8)')
  assert.deepEqual(done.body.attempt.tips, ['Be specific.'].length ? ['Be specific.', 'Name the pay.', 'Say who guides.'] : [])
  const attempt = await app.prisma.assessmentAttempt.findFirst({ where: { userId: raj.id } })
  assert.equal(attempt.employerId, id)

  // Suspending takes the check away again.
  const fresh = (await owner.get('/hr/employer-requests?status=approved')).body.items.find((e) => e.id === id)
  assert.equal((await owner.post(`/hr/employer-requests/${id}/status`, { version: fresh.version, to: 'suspended', reason: 'checking papers' })).status, 200)
  assert.equal((await raj.get('/me/assessment?kind=employer')).body.error, 'employer_not_approved')
})

test('an owner member edits the business details', async () => {
  const sam = await app.signIn('sam@biz.test')
  const made = await sam.post('/me/business', { name: 'Sam Logistics', contactPhone: '9876543210', msg91Token: 'mock-otp' })
  const edited = await sam.put('/me/business', { version: made.body.business.version, data: { contactName: 'Sam K', website: 'https://sam.example' } })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.business.contactName, 'Sam K')
  const stale = await sam.put('/me/business', { version: made.body.business.version, data: { contactName: 'Sam Kay' } })
  assert.equal(stale.status, 409)
})
