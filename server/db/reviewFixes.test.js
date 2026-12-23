// Fixes from the 5 Dec 2026 review (docs/reviews/2026-12-05-feat-sera-vapi-squad.md), against the database.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createTestDb } from './testDb.js'
import { resolveViewer } from './viewer.js'
import { setBirthDate, signInWithGoogle } from './users.js'
import { grantRole } from './admins.js'
import { createTag, listTags, setTagActive } from './tags.js'
import { createJob, updateJob } from './jobs.js'
import { AI_RUNS_PER_HOUR, draftFromJd } from './intake.js'
import { jobHistory } from './hrManage.js'
import { actorOf, logEvent } from './activity.js'

const TODAY = '2026-12-11'
const OWNER = 'owner@rf.test'
let t
let s
let n = 0

const viewerOf = (id) => resolveViewer(t.prisma, { userId: id, issuedAt: Date.now(), method: 'google' }, { ownerEmails: new Set([OWNER]) })
async function person(email, name) {
  const { user } = await signInWithGoogle(t.prisma, { email, emailVerified: true, googleSub: `g-${email}`, name })
  await setBirthDate(t.prisma, await viewerOf(user.id), '1995-01-01', { today: TODAY })
  return user
}
const storage = { bucket: 'test', put: async () => {}, get: async () => Buffer.alloc(0), remove: async () => {} }
const answer = (skills) => async () => ({
  title: 'Developer', companyName: null, description: 'Build things.', responsibilities: null, qualifications: null,
  engagementType: 'Full time', workMode: 'remote', city: null, payMinRupees: null, payMaxRupees: null, payUnit: null, openings: 1,
  startDate: null, applyBy: null, durationValue: null, durationUnit: null, experienceMinYears: null, workHours: null, perks: null,
  skills, notes: [],
})

before(async () => {
  t = await createTestDb()
  const owner = await person(OWNER, 'Owner')
  const ownerV = await viewerOf(owner.id)
  const hrUser = await person('hr@rf.test', 'Hema HR')
  await grantRole(t.prisma, ownerV, { userId: hrUser.id, role: 'hr' })
  const hr = await viewerOf(hrUser.id)
  const fullTime = (await listTags(t.prisma, { kind: 'engagement_type' })).find((x) => x.slug === 'full_time')
  s = { ownerV, hr, fullTime }
})
after(async () => {
  await t?.close()
})

const base = () => ({ title: `Job ${++n}`, companyName: 'Fix Co', description: 'x', engagementTypeTagId: s.fullTime.id, workMode: 'remote' })

test('a draft with many and punctuated AI skills offers only names that save', async () => {
  const old = await createTag(t.prisma, s.ownerV, { kind: 'skill', slug: 'cobol', label: 'COBOL' })
  await setTagActive(t.prisma, s.ownerV, { id: old.id, active: false })
  const out = await draftFromJd(
    t.prisma,
    s.hr,
    { text: 'Developer wanted' },
    { storage, llmCall: answer(['C++', 'MS Office/Excel', 'COBOL', 'React', 'Node', 'SQL', 'Git', 'Docker', 'Linux', 'Testing']), today: TODAY },
  )
  // Spec 0020 (AC-5): C++ and MS Office/Excel are valid skill names now; COBOL is a switched off skill.
  assert.deepEqual(out.matches.skillsNew, ['C++', 'MS Office/Excel', 'React', 'Node', 'SQL', 'Git', 'Docker', 'Linux', 'Testing'])
  assert.deepEqual(out.matches.skillTagIds, [])
  assert.match(out.notes.join(' '), /left out.*COBOL/)

  // What the form sends: the first five new skills, plus a new city, which is counted on its own.
  const job = await createJob(t.prisma, s.hr, { ...base(), workMode: 'on_site', newCities: ['Hinjewadi'], newSkills: out.matches.skillsNew.slice(0, 5) }, { today: TODAY })
  assert.equal(job.skills.length, 5)
})

test('job history names the skills instead of showing ids', async () => {
  const job = await createJob(t.prisma, s.hr, { ...base(), newSkills: ['Welding'] }, { today: TODAY })
  await updateJob(t.prisma, s.hr, { ref: job.ref, version: job.version, data: { newSkills: ['Painting'] } }, { today: TODAY })
  const row = (await jobHistory(t.prisma, s.hr, { ref: job.ref })).items.find((i) => i.field === 'skill_tag_ids')
  assert.equal(row.oldValue, 'Welding')
  assert.equal(row.newValue, 'Painting, Welding')
})

test('typing an employer that is already on file says it was reused', async () => {
  const input = () => ({ ...base(), companyName: undefined, employer: { name: 'Twice Traders', contactName: 'Ravi' } })
  const first = await createJob(t.prisma, s.hr, input(), { today: TODAY })
  assert.equal(first.employerReused, undefined)
  const second = await createJob(t.prisma, s.hr, input(), { today: TODAY })
  assert.equal(second.employerReused, 'Twice Traders')
})

test('parallel JD reads cannot pass the hourly limit', async () => {
  const user = await person('busy@rf.test', 'Busy')
  await grantRole(t.prisma, s.ownerV, { userId: user.id, role: 'hr' })
  const busy = await viewerOf(user.id)
  for (let i = 0; i < AI_RUNS_PER_HOUR - 1; i++) {
    await logEvent(t.prisma, { actor: actorOf(busy), entityType: 'file', entityId: randomUUID(), action: 'ai_draft', field: 'ok' })
  }
  let calls = 0
  const slow = async () => {
    calls++
    await new Promise((r) => setTimeout(r, 50))
    return answer([])()
  }
  const runs = await Promise.allSettled([1, 2, 3].map((i) => draftFromJd(t.prisma, busy, { text: `Job ${i}` }, { storage, llmCall: slow, today: TODAY })))
  assert.equal(runs.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(calls, 1)
})
