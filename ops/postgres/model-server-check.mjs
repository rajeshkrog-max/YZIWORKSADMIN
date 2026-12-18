// Spec 0006, AC-18 (slice 1 task 7): the concurrency parts of AC-5, AC-10 and AC-11 against the real
// Postgres 18, with real parallel connections (PGlite in npm test serialises everything).
//
// It never touches the live tables. It runs in a throwaway schema that yzi_owner creates with the same
// migrations and drops afterwards; the backend role yzi_app reaches it over its normal socket login.
//
//   # on the server, as root (setup, run, teardown):
//   bash ops/postgres/model-server-check.sh
//
// Or by hand: the schema must already exist and be migrated; then, as the app user,
//   sudo -u yzi env $(grep -E '^MARKETPLACE_DATABASE_URL=' /home/yzi/yzi-backend/.env) \
//     /opt/node/bin/node /tmp/model-server-check.mjs --app /home/yzi/yzi-backend --schema check_0006
//
// Prints one PASS or FAIL line per scenario and exits 1 on any failure. Prints no personal data
// (every row it makes is fake).
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const APP = path.resolve(arg('app', '/home/yzi/yzi-backend'))
const SCHEMA = arg('schema', 'check_0006')
if (!/^check_[a-z0-9_]+$/.test(SCHEMA)) {
  console.error('refusing: the schema must be a throwaway check_* schema, never public')
  process.exit(2)
}
const url = process.env.MARKETPLACE_DATABASE_URL
if (!url) {
  console.error('MARKETPLACE_DATABASE_URL is not set')
  process.exit(2)
}

const appRequire = createRequire(path.join(APP, 'package.json'))
const pg = appRequire('pg')
const { PrismaPg } = appRequire('@prisma/adapter-pg')
const load = (rel) => import(pathToFileURL(path.join(APP, rel)).href)
const { PrismaClient } = await load('server/db/generated/client.ts')
const { resolveViewer } = await load('server/db/viewer.js')
const { signInWithGoogle, setBirthDate } = await load('server/db/users.js')
const { createTag, listTags } = await load('server/db/tags.js')
const { grantConsent } = await load('server/db/consents.js')
const { addMember, createEmployer } = await load('server/db/employers.js')
const { createOpportunity, updateOpportunity } = await load('server/db/opportunities.js')
const { apply } = await load('server/db/applications.js')
const { changeStatus } = await load('server/db/status.js')
const { toHttpError } = await load('server/db/errors.js')

const pool = new pg.Pool({ connectionString: url, max: 10, options: `-c search_path=${SCHEMA},public` })
pool.on('error', () => {})
const prisma = new PrismaClient({ adapter: new PrismaPg(pool, { schema: SCHEMA }), log: ['warn'] })

let failed = 0
const report = (ok, name, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

try {
  const [{ schema, who }] = await prisma.$queryRaw`SELECT current_schema() AS schema, current_user AS who`
  if (schema !== SCHEMA) throw new Error(`connected to schema ${schema}, expected ${SCHEMA}`)
  console.log(`running as ${who} in schema ${schema}`)

  const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const ownerEmail = 'owner@check.invalid'
  const ownerEmails = new Set([ownerEmail])
  // A fresh Google session, as feature 15 stamps it (spec 0006 call 21).
  const viewerOf = (userId) => resolveViewer(prisma, { userId, issuedAt: Date.now(), method: 'google' }, { ownerEmails })
  const { user: owner } = await signInWithGoogle(prisma, { email: ownerEmail, emailVerified: true, googleSub: 'check-owner', name: 'Owner' })
  const admin = await viewerOf(owner.id)
  const city = await createTag(prisma, admin, { kind: 'city', slug: 'check-city', label: 'Check City' })
  const [fullTime] = (await listTags(prisma, { kind: 'engagement_type' })).filter((x) => x.slug === 'full_time')

  async function approvedEmployer(name) {
    const e = await createEmployer(prisma, admin, { name, cityTagId: city.id })
    return changeStatus(prisma, admin, { entity: 'employer', id: e.id, version: e.version, to: 'approved' })
  }
  async function draft(employerId, title) {
    return createOpportunity(prisma, admin, { employerId, title, description: 'Check', engagementTypeTagId: fullTime.id, cityTagId: city.id, workMode: 'on_site' })
  }

  // AC-5: twenty parallel applies to one pair leave one row; the rest answer 409 with its id.
  {
    const e = await approvedEmployer('Check Apply Co')
    const d = await draft(e.id, 'Check apply')
    const opp = await changeStatus(prisma, admin, { entity: 'opportunity', id: d.id, version: d.version, to: 'open' })
    const { user } = await signInWithGoogle(prisma, { email: 'candidate@check.invalid', emailVerified: true, googleSub: 'check-candidate', name: 'Cand' })
    let v = await viewerOf(user.id)
    await setBirthDate(prisma, v, '1995-01-01', { today: TODAY })
    await grantConsent(prisma, v, { purpose: 'profile_processing', policyVersion: 'check' })
    v = await viewerOf(user.id)
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => apply(prisma, v, { opportunityId: opp.id }, { today: TODAY })))
    const ok = results.filter((r) => r.status === 'fulfilled')
    const rows = await prisma.application.count({ where: { opportunityId: opp.id } })
    const badLosers = results
      .filter((r) => r.status === 'rejected')
      .filter((r) => {
        const m = toHttpError(r.reason)
        return !(m?.status === 409 && m.body.error === 'conflict' && m.body.applicationId === ok[0]?.value.id)
      })
    report(ok.length === 1 && rows === 1 && badLosers.length === 0, 'AC-5 twenty parallel applies', `ok ${ok.length}, rows ${rows}, other errors ${badLosers.length}`)
  }

  // AC-10: two parallel saves at one version leave one success and one stale_version.
  {
    const e = await approvedEmployer('Check Version Co')
    const d = await draft(e.id, 'Check version')
    const tries = await Promise.allSettled([
      updateOpportunity(prisma, admin, { id: d.id, version: d.version, data: { perks: 'A' } }, { today: TODAY }),
      updateOpportunity(prisma, admin, { id: d.id, version: d.version, data: { perks: 'B' } }, { today: TODAY }),
    ])
    const ok = tries.filter((r) => r.status === 'fulfilled').length
    const stale = tries.filter((r) => r.status === 'rejected' && toHttpError(r.reason)?.body?.error === 'stale_version').length
    const after = await prisma.opportunity.findUnique({ where: { id: d.id } })
    report(ok === 1 && stale === 1 && after.version === d.version + 1, 'AC-10 two parallel saves at one version', `ok ${ok}, stale ${stale}, version ${d.version}→${after.version}`)
  }

  // AC-11: an open move racing a suspension never leaves an open opportunity under a suspended employer.
  {
    const rounds = 15
    let bad = 0
    let suspendedFirst = 0
    let openedFirst = 0
    for (let i = 0; i < rounds; i++) {
      const e = await approvedEmployer(`Check Race Co ${i}`)
      const d = await draft(e.id, `Check race ${i}`)
      await Promise.allSettled([
        changeStatus(prisma, admin, { entity: 'opportunity', id: d.id, version: d.version, to: 'open' }),
        changeStatus(prisma, admin, { entity: 'employer', id: e.id, version: e.version, to: 'suspended', reason: 'race check' }),
      ])
      const emp = await prisma.employer.findUnique({ where: { id: e.id } })
      const opp = await prisma.opportunity.findUnique({ where: { id: d.id } })
      if (emp.approvalStatus === 'suspended' && opp.status === 'open') bad++
      if (opp.status === 'paused') openedFirst++
      if (opp.status === 'draft') suspendedFirst++
    }
    report(bad === 0, 'AC-11 open move racing a suspension', `${rounds} rounds, opened then paused ${openedFirst}, refused ${suspendedFirst}, open under suspended ${bad}`)
  }

  // AC-8 again, in this schema, through the app's own connection.
  {
    const denied = []
    for (const run of [
      (tx) => tx.$executeRaw`UPDATE activity_log SET action = action`,
      (tx) => tx.$executeRaw`DELETE FROM activity_log`,
      (tx) => tx.$executeRaw`TRUNCATE activity_log`,
    ]) {
      const err = await prisma.$transaction(run).then(() => null, (e) => e)
      denied.push(Boolean(err && /42501/.test(JSON.stringify({ m: err.message, d: err.meta }))))
    }
    report(denied.every(Boolean), 'AC-8 yzi_app cannot update, delete or truncate activity_log', denied.join(','))
  }
} catch (err) {
  failed++
  console.log(`FAIL  setup or run stopped: ${err?.code ?? err?.name ?? 'error'}`)
} finally {
  await prisma.$disconnect().catch(() => {})
  await pool.end().catch(() => {})
}
process.exit(failed ? 1 : 0)
