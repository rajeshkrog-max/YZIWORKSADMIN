// Spec 0020 (AC-14): the owner report lists stored values that break a field rule. Read only, admins and
// owners only, no personal values, at most 500 items per kind, and it changes nothing.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'
import { checkRecord, createCollector, MAX_ITEMS_PER_KIND } from '../../netlify/lib/fields/dataCheck.js'

let app
before(async () => {
  app = await startTestApp()
})
after(() => app.close())

test('lists old values that break a rule, with the fix link, and no personal value', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  const person = await app.candidate('legacy@check.test', 'Legacy Person')
  // Values saved before the rules: written straight to the database, as old data would be.
  await app.prisma.user.update({ where: { id: person.id }, data: { name: 'Shivam123' } })
  await app.prisma.candidateProfile.update({ where: { id: person.profileId }, data: { headline: 'Call me on 9876543210' } })
  const skill = await app.prisma.tag.create({ data: { kind: 'skill', slug: 'nine-zero-one-one', label: '9011256256' } })
  const hr = await app.signIn('hr@check.test')
  await owner.post('/hr/team', { email: 'hr@check.test', role: 'hr' })
  const before = await app.prisma.user.findUnique({ where: { id: person.id } })

  const r = await owner.get('/hr/data-check')
  assert.equal(r.status, 200)
  assert.ok(r.body.scannedAt)
  const name = r.body.items.find((i) => i.kind === 'user' && i.id === person.id)
  assert.deepEqual({ field: name.field, rule: name.rule, fixPath: name.fixPath }, { field: 'name', rule: 'Please use letters only in your name', fixPath: null })
  assert.equal('value' in name, false, 'a personal field gives no value')
  const headline = r.body.items.find((i) => i.kind === 'profile')
  assert.equal(headline.rule, 'Please remove the phone number')
  assert.equal('value' in headline, false)
  const bad = r.body.items.find((i) => i.kind === 'skill' && i.id === skill.id)
  assert.equal(bad.value, '9011256256')
  assert.equal(bad.fixPath, '/recruitment/lists?q=9011256256')
  assert.ok(r.body.counts.user >= 1 && r.body.counts.skill >= 1)
  assert.equal(JSON.stringify(r.body).includes('Shivam123'), false)
  assert.equal(JSON.stringify(r.body).includes('9876543210'), false)
  assert.ok(!JSON.stringify(r.body).includes('@check.test'), 'no emails')

  const after = await app.prisma.user.findUnique({ where: { id: person.id } })
  assert.equal(after.updatedAt.getTime(), before.updatedAt.getTime(), 'the report changes nothing')
  assert.equal((await hr.get('/hr/data-check')).status, 403)
  assert.equal((await app.guest('/hr/data-check')).status, 401)
})

test('clean records give no items; a stored +91 phone and a good job pass', () => {
  assert.deepEqual(checkRecord('user', { id: 'u', name: 'Asha Rao', email: 'asha@example.com', phone: '+919876543210', birthDate: new Date('1998-05-05') }), [])
  assert.deepEqual(checkRecord('job', { id: 'j', ref: 7, title: 'Sales Executive – Pune', description: 'Sell to shops in Pune.', payMinPaise: 1000000, payMaxPaise: 2000000, openings: 3 }), [])
  const [pay] = checkRecord('job', { id: 'j', ref: 7, title: 'Sales', description: 'Sell.', payMinPaise: 3000000, payMaxPaise: 2000000 })
  assert.deepEqual({ field: pay.field, fixPath: pay.fixPath, value: pay.value }, { field: 'payMaxPaise', fixPath: '/recruitment/jobs/7', value: '2000000' })
  const [phone] = checkRecord('employer', { id: 'e', name: 'Acme', contactPhone: '12345' })
  assert.equal(phone.field, 'contactPhone')
  assert.equal('value' in phone, false, 'the contact phone is personal')
  const [long] = checkRecord('job', { id: 'j', ref: 1, title: 'Sales', description: `${'x'.repeat(70)} www.acme.com` })
  assert.equal(long.value.length, 60)
})

test('keeps at most 500 items per kind but counts every one', () => {
  const c = createCollector()
  for (let i = 0; i < MAX_ITEMS_PER_KIND + 20; i++) c.add('skill', { id: String(i), label: '9011256256' })
  const { items, counts } = c.result()
  assert.equal(items.length, MAX_ITEMS_PER_KIND)
  assert.equal(counts.skill, MAX_ITEMS_PER_KIND + 20)
})
