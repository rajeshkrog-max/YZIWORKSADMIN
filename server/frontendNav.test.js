// Source checks for frontend rules that broke once (4 Dec 2026). There is no DOM test runner in this repo,
// so these read the JSX like frontendContract.test.js does; /check verify covers the rendered behaviour.
// Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { toColumnName } from '../netlify/lib/marketplace/personalFields.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n')
const between = (text, from, to) => {
  const a = text.indexOf(from)
  const b = text.indexOf(to, a + from.length)
  assert.ok(a >= 0 && b > a, `markers "${from}" … "${to}" not found`)
  return text.slice(a, b)
}
const paths = (block, pattern = /to="(\/[^"]*)"/g) => [...block.matchAll(pattern)].map((m) => m[1])
// Spec 0008 AC-1 as changed on 22 Dec 2026: the menu comes from one pure function (menuRules.js mainLinks), so the Navbar,
// its phone menu and the marketplace header cannot drift. The renames: /jobs → /work, /my-work → /dashboard, /hr → /recruitment.
const { mainLinks, isBusinessOnly, showWorkerMenus } = await import('../src/components/marketplace/menuRules.js')
const labelsOf = (me) => mainLinks(me).map(([, label]) => label)
const pathsOf = (me) => mainLinks(me).map(([to]) => to)

test('22 Dec 2026: the menu follows the account (guest, talent, business, recruitment)', () => {
  assert.deepEqual(labelsOf(null), ['Find Work', 'Find People', 'Meet Ai Sera', 'About Us'])
  const talent = { roles: {}, hasProfile: true }
  assert.deepEqual(labelsOf(talent), ['Find Work', 'Find People', 'Meet Ai Sera', 'About Us', 'Dashboard'])
  // A business account never sees the worker pages.
  const business = { roles: {}, employer: { name: 'Acme' }, hasProfile: true }
  assert.equal(isBusinessOnly(business), true)
  assert.equal(showWorkerMenus(business), false)
  assert.deepEqual(pathsOf(business), ['/business', '/business/requirements', '/about'])
  // Recruitment staff with no worker profile see Recruitment, not Dashboard.
  const hr = { roles: { hr: true }, hasProfile: false }
  assert.equal(showWorkerMenus(hr), false)
  assert.deepEqual(pathsOf(hr), ['/work', '/business', '/meet-sera', '/about', '/recruitment/jobs'])
  assert.deepEqual(labelsOf({ roles: { hr: true, admin: true }, hasProfile: true }).slice(-2), ['Dashboard', 'Recruitment'])
})

test('22 Dec 2026: Navbar, its phone menu and the marketplace header all use mainLinks', () => {
  const navbar = read('src/components/Navbar.jsx')
  assert.equal(navbar.match(/links\.map\(/g)?.length, 2, 'desktop and phone menus both come from the shared list')
  assert.match(navbar, /import \{ mainLinks \}/)
  assert.match(read('src/components/marketplace/MpShell.jsx'), /<Navbar\b/, 'marketplace pages reuse the site Navbar')
  for (const file of ['src/components/Navbar.jsx', 'src/components/marketplace/MpShell.jsx', 'src/components/marketplace/AccountMenu.jsx', 'src/components/marketplace/HrGate.jsx']) {
    const text = read(file)
    assert.doesNotMatch(text, />\s*HR( workspace)?\s*</, `${file} has no "HR" label`)
    assert.doesNotMatch(text, /HR workspace/, `${file} says Recruitment workspace`)
  }
})

test('22 Dec 2026: old addresses (/jobs, /my-work, /hr) redirect to the new ones and no page links to an old one', () => {
  const app = read('src/App.jsx')
  for (const [from, to] of [['/jobs', '/work'], ['/my-work', '/dashboard'], ['/hr', '/recruitment']]) {
    assert.ok(app.includes(`<MovedTo from="${from}" to="${to}" />`), `${from} moves to ${to}`)
  }
  for (const file of ['src/pages', 'src/components']) {
    const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))
    for (const f of walk(file).filter((x) => /\.jsx?$/.test(x))) {
      assert.doesNotMatch(read(f), /(['"`])\/(jobs|my-work|hr)[/'"`?]/, `${f} links to an old address`)
    }
  }
})

test('spec 0008 AC-1: both headers use the shared account menu, with Dashboard, My profile, Recruitment workspace for staff, and Sign out', () => {
  const menu = read('src/components/marketplace/AccountMenu.jsx')
  assert.match(menu, /My profile/)
  assert.match(menu, /Dashboard/)
  assert.match(menu, /me\.roles\?\.hr && \([\s\S]*?Recruitment workspace/, 'Recruitment workspace shows for recruitment staff only')
  assert.match(menu, /showWorkerMenus\(me\)/, 'Dashboard and My profile follow menuRules')
  assert.match(menu, /onSignOut\(\)[\s\S]*?Sign out/)
  const navbar = read('src/components/Navbar.jsx')
  assert.match(navbar, /import AccountMenu from '\.\/marketplace\/AccountMenu'/)
  assert.equal(navbar.match(/<AccountMenu /g)?.length, 2, 'desktop and phone both show the account menu')
  const shell = read('src/components/marketplace/MpShell.jsx')
  assert.match(shell, /import Navbar from '\.\.\/Navbar'/, 'MpShell renders the shared Navbar')
  assert.doesNotMatch(shell, /<header\b/, 'no second copy of the header')
  assert.doesNotMatch(shell, /function AccountMenu/, 'no second copy of the menu')
})

test('spec 0008 AC-1: Home and About show the site Navbar; About has no separate back link', () => {
  assert.match(read('src/pages/Home.jsx'), /<Navbar \/>/)
  const about = read('src/pages/AboutUs.jsx')
  assert.match(about, /<Navbar \/>/)
  assert.doesNotMatch(about, /Back to YZI Works/)
})

test('spec 0009 AC-11: History has a label for every job field HR can change, keyed by the column name the log stores', () => {
  const history = read('src/components/marketplace/JobHistory.jsx')
  const labels = new Set([...between(history, 'const FIELD_LABELS = {', '\n}\n').matchAll(/(\w+):\s*'/g)].map((m) => m[1]))
  const fields = [
    'status', 'active', 'visible', 'masked', 'title', 'description', 'responsibilities', 'qualifications', 'engagementTypeTagId',
    'cityTagId', 'pinCode', 'workMode', 'payMinPaise', 'payMaxPaise', 'payUnit', 'payDisclosed', 'openings', 'startDate', 'applyBy',
    'durationValue', 'durationUnit', 'experienceMinYears', 'workHours', 'perks', 'employerId',
  ]
  const missing = fields.map(toColumnName).filter((c) => !labels.has(c))
  assert.deepEqual(missing, [], 'History would show these raw column names')
})

test('spec 0009 AC-13: Needs attention opens the filtered lists the spec names, and the Recruitment Requirements list reads those addresses', () => {
  const jobs = read('src/pages/HrJobs.jsx')
  for (const href of ['/recruitment/applications?stale=1', '/recruitment/jobs?status=draft&staleDrafts=1', '/recruitment/jobs?status=open&pastApplyBy=1']) {
    assert.ok(jobs.includes(`'${href}'`), `links to ${href}`)
  }
  const views = between(jobs, 'function viewFromParams', '\n}\n')
  assert.match(views, /staleDrafts'\) === '1'\) return 'stale_drafts'/)
  assert.match(views, /pastApplyBy'\) === '1'\) return 'past_apply_by'/)
})

test('spec 0010 AC-8: any unknown address renders the Page not found page with the site bar', () => {
  const app = read('src/App.jsx')
  assert.match(app, /<Route path="\*" element={<NotFound \/>} \/>\n\s*<\/Routes>/, 'the catch all route is the last one')
  const page = read('src/pages/NotFound.jsx')
  assert.match(page, /<Navbar \/>/)
  assert.match(page, /Page not found/)
})

test('spec 0011 AC-2: PIN, State and City picker is used on the profile and job forms', () => {
  for (const file of ['src/pages/Profile.jsx', 'src/pages/HrJobEdit.jsx', 'src/pages/BusinessRequirement.jsx']) {
    const text = read(file)
    assert.match(text, /<LocationPicker/, `${file} uses the location picker`)
    assert.doesNotMatch(text, /New cities come in through an import/, `${file} no longer sends people to an import for a city`)
  }
  assert.match(read('src/pages/Profile.jsx'), /newSkills/, 'candidates can add new skills')
  assert.doesNotMatch(read('src/pages/HrJobEdit.jsx'), /newCities:/, 'job form no longer sends typed cities')
  // The old Find Work city and skill pickers (which listed only tags with public jobs) went when /work became one list (23 Dec 2026).
})
