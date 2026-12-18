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
const NAV = ['/jobs', '/business', '/meet-sera', '/about', '/my-work', '/hr/jobs']

test('spec 0008 AC-1: the main Navbar, its phone menu and the marketplace header list the same links in the same order', () => {
  const navbar = read('src/components/Navbar.jsx')
  assert.deepEqual(paths(between(navbar, '{/* Desktop Menu */}', '{/* Desktop account')), NAV)
  assert.deepEqual(paths(between(navbar, '{/* Mobile Menu', 'Theme</span>')).filter((p) => p !== '/signin'), NAV)
  const shell = between(read('src/components/marketplace/MpShell.jsx'), 'function useLinks', '\n}\n')
  assert.deepEqual(paths(shell, /\['(\/[^']*)'/g), NAV)
  for (const [file, text] of [['Navbar', navbar], ['MpShell', shell]]) {
    assert.match(text, /HR workspace/, `${file} names the HR link "HR workspace"`)
    assert.doesNotMatch(text, />\s*HR\s*</, `${file} has no bare "HR" link`)
  }
})

test('spec 0008 AC-1: both headers use the shared account menu, with My profile, HR workspace for HR, and Sign out', () => {
  const menu = read('src/components/marketplace/AccountMenu.jsx')
  assert.match(menu, /My profile/)
  assert.match(menu, /me\.roles\?\.hr && \([\s\S]*?HR workspace/, 'HR workspace shows for HR only')
  assert.match(menu, /onSignOut\(\)[\s\S]*?Sign out/)
  const navbar = read('src/components/Navbar.jsx')
  assert.match(navbar, /import AccountMenu from '\.\/marketplace\/AccountMenu'/)
  assert.equal(navbar.match(/<AccountMenu /g)?.length, 2, 'desktop and phone both show the account menu')
  const shell = read('src/components/marketplace/MpShell.jsx')
  assert.match(shell, /import AccountMenu from '\.\/AccountMenu'/)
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
    'cityTagId', 'workMode', 'payMinPaise', 'payMaxPaise', 'payUnit', 'payDisclosed', 'openings', 'startDate', 'applyBy',
    'durationValue', 'durationUnit', 'experienceMinYears', 'workHours', 'perks', 'employerId',
  ]
  const missing = fields.map(toColumnName).filter((c) => !labels.has(c))
  assert.deepEqual(missing, [], 'History would show these raw column names')
})

test('spec 0009 AC-13: Needs attention opens the filtered lists the spec names, and HR Jobs reads those addresses', () => {
  const jobs = read('src/pages/HrJobs.jsx')
  for (const href of ['/hr/applications?stale=1', '/hr/jobs?status=draft&staleDrafts=1', '/hr/jobs?status=open&pastApplyBy=1']) {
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

test('spec 0010 AC-1, AC-3, AC-4: city is typed with search on the profile and job forms; Find Work filters ask only for what has jobs', () => {
  for (const file of ['src/pages/Profile.jsx', 'src/pages/HrJobEdit.jsx']) {
    const text = read(file)
    assert.match(text, /<CityPicker/, `${file} uses the city picker`)
    assert.doesNotMatch(text, /New cities come in through an import/, `${file} no longer sends people to an import for a city`)
  }
  assert.match(read('src/pages/Profile.jsx'), /newSkills/, 'candidates can add new skills')
  assert.match(read('src/pages/HrJobEdit.jsx'), /newCities: !form\.cityTagId && newCity\.trim\(\)/, 'every job form save sends a typed city')
  assert.match(read('src/pages/Jobs.jsx'), /scope: k === 'engagement_type' \? '' : 'jobs'/)
})
