// Spec 0007 pure modules: session cookie, CSV safety, import parsing and row rules, visibility, names.
// Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { SESSION_LIMITS, parseCookies, readSession, sessionCookie, sessionKey, sessionState, signSession } from './sessionCookie.js'
import { csvCell, toCsv } from './csvSafe.js'
import { ImportFileError, decodeCsv, parseDateCell, readSheet, validateRows } from './jobImport.js'
import { cleanUploadName } from './jobImportRules.js'
import { canApplyTo, isExpired, isPublicJob } from './jobVisibility.js'
import { cleanBlock, cleanLine, looseKey, nameKey, tagSlug } from './names.js'
import { jobFromProjection } from './jobShape.js'

const KEY = sessionKey('k'.repeat(40))
const HOUR = 3600 * 1000

test('AC-2: session cookies are signed, shaped and limited (idle 30 days, 12 hours privileged, 90 days absolute)', () => {
  assert.equal(sessionKey('short'), null)
  assert.equal(sessionKey(''), null)
  const now = Date.UTC(2026, 10, 29)
  const value = signSession({ u: 'user-1', iat: now, m: 'google', seen: now }, KEY)
  assert.deepEqual(readSession(value, KEY), { u: 'user-1', iat: now, m: 'google', seen: now })
  assert.equal(readSession(value, sessionKey('z'.repeat(40))), null, 'another key')
  assert.equal(readSession(`${value}x`, KEY), null, 'tampered signature')
  const [body, sig] = value.split('.')
  const forged = Buffer.from(JSON.stringify({ u: 'admin', iat: now, m: 'google', seen: now })).toString('base64url')
  assert.equal(readSession(`${forged}.${sig}`, KEY), null, 'tampered body')
  assert.equal(readSession(body, KEY), null)
  const p = readSession(value, KEY)
  assert.deepEqual(sessionState(p, { now: now + 2 * HOUR }), { valid: true, refresh: false })
  assert.deepEqual(sessionState(p, { now: now + 2 * HOUR, privileged: true }), { valid: true, refresh: true })
  assert.equal(sessionState(p, { now: now + 13 * HOUR, privileged: true }).valid, false, 'HR idle 13 hours')
  assert.equal(sessionState(p, { now: now + 13 * HOUR }).valid, true, 'a candidate stays')
  assert.equal(sessionState(p, { now: now + SESSION_LIMITS.idleMs + 1 }).valid, false, 'idle 30 days')
  assert.equal(sessionState({ ...p, seen: now + 89 * 24 * HOUR }, { now: now + 91 * 24 * HOUR }).valid, false, 'absolute 90 days')
  assert.match(sessionCookie('v', { secure: true, iat: now, now }), /^__Host-yzi_mp=v; Max-Age=7776000; Path=\/; HttpOnly; SameSite=Lax; Secure$/)
  assert.equal(parseCookies('a=1; __Host-yzi_mp=x.y; a=2').get('a'), '1')
})

test('AC-9: CSV cells are quoted and formula safe, the file starts with a BOM', () => {
  assert.equal(csvCell('=cmd|"/c calc"'), `"'=cmd|""/c calc"""`)
  for (const risky of ['+1', '-2', '@x', '\tx', '\rx', '\nx', '＝1', '＋1', '－1', '＠x']) assert.ok(csvCell(risky).startsWith(`"'`), risky)
  assert.equal(csvCell(12), '"12"')
  assert.equal(toCsv(['row', 'reason'], [[2, 'title: required']]), '\uFEFF"row","reason"\r\n"2","title: required"\r\n')
})

test('AC-4, AC-5: file and header checks', () => {
  const code = (fn) => {
    try {
      fn()
    } catch (e) {
      if (e instanceof ImportFileError) return e.code
      throw e
    }
    return null
  }
  assert.equal(code(() => decodeCsv(Buffer.alloc(0))), 'file_empty')
  assert.equal(code(() => decodeCsv(Buffer.from('  \n'))), 'file_empty')
  assert.equal(code(() => decodeCsv(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]))), 'file_type')
  assert.equal(code(() => decodeCsv(Buffer.from([0x61, 0xe9, 0x62]))), 'file_encoding')
  assert.equal(decodeCsv(Buffer.from('\uFEFFtitle', 'utf8')), 'title')
  assert.equal(code(() => readSheet('\n\nTitle')), 'missing_headers')
  assert.equal(code(() => readSheet(Array.from({ length: 41 }, (_, i) => `c${i}`).join(','))), 'too_many_columns')
  const sheet = readSheet('Title,Company Name,DESCRIPTION,engagement-type,Work_Mode,city,Notes\nA,B,C,Full time,Remote,,x\n\n"T2","Co","line1\nline2",Shift,Hybrid,Pune,\n')
  assert.deepEqual(sheet.rows.map((r) => r.rowNumber), [2, 4], 'blank row 3 keeps its number')
  assert.equal(sheet.rows[1].cells.description, 'line1\nline2')
  assert.deepEqual(sheet.warnings, ['Ignored unknown columns: Notes'])
  assert.equal(code(() => readSheet('title,company_name,description,engagement_type,work_mode,city\n')), 'file_no_rows')
  try {
    readSheet('title,title,company_name')
  } catch (e) {
    assert.equal(e.code, 'duplicate_headers')
    assert.deepEqual(e.headers, ['title'])
  }
  assert.deepEqual(cleanUploadName('C:\\Users\\me\\Jobs List.XLSX'), { name: 'Jobs List.XLSX', kind: 'xlsx' })
  assert.equal(cleanUploadName('jobs.txt'), null)
})

test('AC-6: row rules, one reason per broken rule, never the cell value', () => {
  const lookups = {
    engagementTypes: new Map([
      ['fulltime', { id: 'ft', active: true }],
      ['shift', { id: 'sh', active: true }],
    ]),
    cities: new Map([
      ['pune', { id: 'pune', active: true }],
      ['old town', { id: 'old', active: false }],
    ]),
    skills: new Map(),
    employers: new Map([['pending co', { id: 'e1', name: 'Pending Co', approvalStatus: 'pending' }]]),
  }
  const row = (n, cells) => ({ rowNumber: n, cells: { title: 'Job', company_name: 'Co', description: 'D', engagement_type: 'Full-Time', work_mode: 'On site', city: 'Pune', ...cells }, extraCells: false })
  const { valid, failures, newSkills } = validateRows(
    [
      row(2, { masked: 'Y', pay_min: '₹18,000', pay_max: '20000', pay_unit: 'Months', skills: 'Billing; billing , Tally' }),
      row(3, { masked: 'Maybe' }),
      row(4, { engagement_type: 'Gig' }),
      row(5, { work_mode: 'wfh' }),
      row(6, { city: '' }),
      row(7, { pay_min: '12.5', pay_unit: 'month' }),
      row(8, { pay_min: '5', pay_max: '3', pay_unit: 'month' }),
      row(9, { start_date: '31/02/2026' }),
      row(10, { company_name: 'pending  co' }),
      row(11, { city: 'Old Town' }),
      row(12, { duration_value: '3' }),
      row(13, { title: 'x'.repeat(121) }),
      { ...row(14, {}), extraCells: true },
      row(15, { title: 'Job', company_name: 'CO' }),
    ],
    lookups,
  )
  assert.deepEqual(valid.map((v) => v.rowNumber), [2])
  assert.equal(valid[0].data.payMinPaise, 1_800_000)
  assert.equal(valid[0].data.payUnit, 'month')
  assert.equal(valid[0].data.masked, true)
  assert.deepEqual([...newSkills.values()], ['Billing', 'Tally'])
  const reasons = Object.fromEntries(failures.map((f) => [f.row, f.reason]))
  assert.match(reasons[3], /^masked:/)
  assert.match(reasons[4], /^engagement_type:/)
  assert.match(reasons[5], /^work_mode:/)
  assert.match(reasons[6], /^city:/)
  assert.match(reasons[7], /^pay_min:/)
  assert.match(reasons[8], /pay_min: must not be more than pay_max/)
  assert.match(reasons[9], /^start_date:/)
  assert.match(reasons[10], /not approved/)
  assert.match(reasons[11], /switched off/)
  assert.match(reasons[12], /give both or neither/)
  assert.match(reasons[13], /at most 120/)
  assert.match(reasons[14], /more cells/)
  assert.equal(reasons[15], 'Duplicate of row 2')
  assert.ok(!failures.some((f) => /Maybe|Gig|wfh/.test(f.reason)))
  assert.deepEqual(parseDateCell('05/12/2026', 'd'), { value: '2026-12-05' })
})

test('AC-14, AC-15: visibility rules', () => {
  const job = { visible: true, active: true, status: 'open', applyBy: '2026-11-29' }
  assert.equal(isPublicJob(job), true)
  assert.equal(isPublicJob({ ...job, visible: false }), false)
  assert.equal(isPublicJob({ ...job, status: 'draft' }), false)
  assert.equal(isExpired(job, '2026-11-29'), false)
  assert.equal(isExpired(job, '2026-11-30'), true)
  assert.equal(isExpired({ ...job, active: false }, '2026-11-29'), true)
  assert.equal(isExpired({ ...job, status: 'paused' }, '2026-11-29'), true)
  assert.equal(canApplyTo(job, '2026-11-29'), true)
  assert.equal(canApplyTo({ ...job, visible: false }, '2026-11-29'), false)
})

test('names: cleanup and keys', () => {
  assert.equal(cleanLine('  Fresh\u200b  Mart\tLtd '), 'Fresh Mart Ltd')
  assert.equal(cleanBlock('a  \r\nb\n\n\n\nc\u0007'), 'a\nb\n\nc')
  assert.equal(nameKey(' ACME   Pvt '), 'acme pvt')
  assert.equal(looseKey('Full-Time'), 'fulltime')
  assert.equal(tagSlug('Navi Mumbai (East)'), 'navi_mumbai_east')
})

test('AC-17: the board card carries the real company for HR viewers too (they get companyName, not company)', () => {
  const base = { ref: 7, slug: 's', title: 'T', workMode: 'on_site', expired: false }
  assert.equal(jobFromProjection({ ...base, company: 'Acme' }).company, 'Acme')
  assert.equal(jobFromProjection({ ...base, companyName: 'Acme HR View' }).company, 'Acme HR View')
})
