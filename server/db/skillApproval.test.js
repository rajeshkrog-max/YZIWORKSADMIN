// Spec 0013 AC-7 to AC-9: the starter skill list, approval of typed skills, and what each picker offers.
// PGlite with every migration applied, so the starter list comes from the migration itself.
import test, { after, before } from 'node:test'
import fs from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { citext } from '@electric-sql/pglite/contrib/citext'
import assert from 'node:assert/strict'
import { ROLES_SQL, createTestDb, makeReady } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { signInWithGoogle } from './users.js'
import { tagsFromNames } from './tags.js'
import { listPublicTags } from './publicTags.js'
import { inTransaction } from './shared.js'

const OWNER = 'owner@skills.test'
let t
before(async () => {
  t = await createTestDb({ seededSkills: true })
})
after(async () => {
  await t?.close()
})

const viewerOf = (userId) => resolveViewer(t.prisma, { userId, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) })
async function person(email) {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name: 'Person' })
  return { user, viewer: await viewerOf(user.id) }
}
const labels = (items) => items.map((i) => i.label)

test('AC-7: the starter list is offered to guests and everyone, with no public jobs at all', async () => {
  const guest = await listPublicTags(t.prisma, null, { kind: 'skill', limit: 500 })
  assert.ok(guest.length >= 100, `starter list has ${guest.length}`)
  assert.ok(labels(guest).includes('Communication'))
  assert.ok(labels(guest).includes('MS Excel'))
  const found = await listPublicTags(t.prisma, null, { kind: 'skill', q: 'comm', limit: 500 })
  assert.deepEqual(labels(found), ['Communication'])
  const rows = await t.prisma.tag.findMany({ where: { kind: 'skill' } })
  assert.ok(rows.every((r) => r.approvedAt), 'every starter skill is approved')
})

test('AC-9: Find Work filters (scope jobs) still list only skills on public jobs', async () => {
  assert.deepEqual(await listPublicTags(t.prisma, null, { kind: 'skill', scope: 'jobs' }), [])
})

test('AC-8: a skill typed by a job seeker waits and is offered only to them; HR and admin skills are approved at once', async () => {
  const seeker = await person('seeker@skills.test')
  const other = await person('other@skills.test')
  const owner = await person(OWNER)
  assert.equal(owner.viewer.canManageJobs, true)

  const [mine] = await inTransaction(t.prisma, (tx) => tagsFromNames(tx, seeker.viewer, 'skill', ['Beekeeping'], 'profile'))
  assert.equal(mine.approvedAt, null)
  const profile = await makeReady(t.prisma, seeker.user.id)
  await t.prisma.profileTag.create({ data: { profileId: profile.id, tagId: mine.id } })
  assert.ok(labels(await listPublicTags(t.prisma, seeker.viewer, { kind: 'skill', limit: 500 })).includes('Beekeeping'), 'the author sees it')
  assert.ok(!labels(await listPublicTags(t.prisma, other.viewer, { kind: 'skill', limit: 500 })).includes('Beekeeping'), 'others do not')
  assert.ok(!labels(await listPublicTags(t.prisma, null, { kind: 'skill', limit: 500 })).includes('Beekeeping'), 'guests do not')

  const [staff] = await inTransaction(t.prisma, (tx) => tagsFromNames(tx, owner.viewer, 'skill', ['Drone piloting'], 'job_edit'))
  assert.ok(staff.approvedAt)
  assert.ok(labels(await listPublicTags(t.prisma, other.viewer, { kind: 'skill', limit: 500 })).includes('Drone piloting'))

  // The same name typed again reuses the tag and never approves it by the back door.
  const [again] = await inTransaction(t.prisma, (tx) => tagsFromNames(tx, other.viewer, 'skill', ['beekeeping'], 'profile'))
  assert.equal(again.id, mine.id)
  assert.equal((await t.prisma.tag.findUnique({ where: { id: mine.id } })).approvedAt, null)
})

test('the migration on an existing database: approves old skills and starter names, leaves profile typed ones', async () => {
  const dir = new URL('../../prisma/migrations/', import.meta.url)
  const names = (await fs.readdir(dir)).filter((n) => !n.includes('.')).sort()
  const at = names.findIndex((n) => n.endsWith('_skill_approval'))
  assert.ok(at > 0, 'the skill approval migration exists')
  const last = names[at]
  const db = await PGlite.create({ extensions: { pg_trgm, citext } })
  try {
    await db.exec('CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;')
    await db.exec(ROLES_SQL)
    await db.exec('SET ROLE yzi_owner')
    for (const n of names.slice(0, at)) await db.exec(await fs.readFile(new URL(`${n}/migration.sql`, dir), 'utf8'))
    const add = async (slug, label, reason) => {
      const { rows } = await db.query(`INSERT INTO tags (id, kind, slug, label, active, sort_order, created_at, updated_at) VALUES (gen_random_uuid(), 'skill', $1, $2, true, 0, now(), now()) RETURNING id`, [slug, label])
      if (reason) await db.query(`INSERT INTO activity_log (id, actor_kind, entity_type, entity_id, action, reason, created_at) VALUES (gen_random_uuid(), 'user', 'tag', $1, 'created', $2, now())`, [rows[0].id, reason])
    }
    await add('billing', 'Billing', 'job_edit') // an HR typed skill: approved
    await add('beekeeping', 'Beekeeping', 'profile') // a job seeker typed skill: stays private
    await add('ms-excel', 'ms excel', 'profile') // a job seeker typed starter name: approved by the starter list
    await db.exec(await fs.readFile(new URL(`${last}/migration.sql`, dir), 'utf8'))
    const { rows } = await db.query("SELECT slug, label, approved_at IS NOT NULL AS approved FROM tags WHERE kind = 'skill'")
    const by = new Map(rows.map((r) => [r.slug, r]))
    assert.equal(by.get('billing').approved, true)
    assert.equal(by.get('beekeeping').approved, false)
    assert.equal(by.get('ms-excel').approved, true)
    assert.equal(by.get('ms-excel').label, 'ms excel', 'an existing skill keeps its own spelling')
    assert.equal(rows.filter((r) => r.slug === 'ms-excel').length, 1, 'no duplicate is added')
    assert.ok(rows.length > 100)
    assert.equal((await db.query("SELECT count(*)::int AS n FROM tags WHERE kind = 'city' AND approved_at IS NOT NULL")).rows[0].n, 0)
  } finally {
    await db.close()
  }
})
