// The sitemap lists the live board and nothing else (spec 0012 call 18).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { startTestApp } from './testApp.js'

let app
before(async () => {
  app = await startTestApp()
})
after(() => app.close())

test('sitemap.xml lists site pages and live public jobs only', async () => {
  const owner = await app.signIn('owner@app.test', 'Owner')
  const type = await app.prisma.tag.findFirst({ where: { kind: 'engagement_type', active: true }, orderBy: { slug: 'asc' } })
  const make = async (title, over = {}) => {
    const r = await owner.post('/hr/jobs', { title, description: 'Work.', workMode: 'remote', engagementTypeTagId: type.id, companyName: 'Sitemap Co', visible: true, ...over })
    assert.equal(r.status, 201, JSON.stringify(r.body))
    return r.body.job
  }
  const live = await make('Live job')
  const hidden = await make('Hidden job', { visible: false })
  const closed = await make('Closed job')
  await app.prisma.opportunity.update({ where: { id: closed.id }, data: { status: 'closed', active: false } })
  const requirement = await app.prisma.opportunity.findFirst({ where: { ref: live.ref } })
  assert.ok(requirement)

  const res = await app.guest('/sitemap.xml')
  assert.equal(res.status, 200)
  assert.match(res.text, /<urlset/)
  assert.ok(res.text.includes('http://localhost:5173/work</loc>'))
  assert.ok(res.text.includes('http://localhost:5173/terms</loc>'))
  assert.ok(res.text.includes('http://localhost:5173/refund-policy</loc>'))
  assert.ok(res.text.includes(`/work/${live.ref}-`))
  assert.ok(!res.text.includes(`/work/${hidden.ref}-`), 'a hidden job is not listed')
  assert.ok(!res.text.includes(`/work/${closed.ref}-`), 'a closed job is not listed')
  assert.ok(!res.text.includes('Sitemap Co'))

  const head = await app.guest('/sitemap.xml', { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.text, '')
})
