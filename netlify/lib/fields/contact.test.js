import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findContact } from './contact.js'

const here = path.dirname(fileURLToPath(import.meta.url))

test('finds phones, emails and links (AC-9)', () => {
  assert.equal(findContact('call 9876543210'), 'phone number')
  assert.equal(findContact('call +91-98765-43210'), 'phone number')
  assert.equal(findContact('call 98765 43210 now'), 'phone number')
  assert.equal(findContact('office 020 2567 8901'), 'phone number')
  assert.equal(findContact('9876543210 2024'), 'phone number')
  assert.equal(findContact('mail a.b@c.in'), 'email address')
  assert.equal(findContact('http://x.y'), 'link')
  assert.equal(findContact('www.acme'), 'link')
  assert.equal(findContact('acme.co.in'), 'link')
  assert.equal(findContact('ACME.COM'), 'link')
})

test('does not mistake ordinary text (AC-9)', () => {
  for (const s of ['B.Com', 'M.Com graduate', 'batches 2024 2025 2026', '2024-25', '3 00 000 - 4 00 000', 'ASP.NET, VB.NET, ADO.NET', 'Node.js', 'Class 12', '₹25,000 a month', 'PIN 411001', 'Inside sales', ''])
    assert.equal(findContact(s), null, s)
})

// The real job texts we already show: only real contacts may trip the detector.
const texts = []
const fixtures = path.join(here, '../marketplace/feedJobs/fixtures')
for (const f of fs.readdirSync(fixtures).filter((n) => n.endsWith('.json'))) {
  const walk = (v) => {
    if (typeof v === 'string' && v.length > 40) texts.push([f, v])
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(JSON.parse(fs.readFileSync(path.join(fixtures, f), 'utf8')))
}
{
  const campus = await import('../marketplace/feedJobs/campusJobs.js')
  const walk = (v) => {
    if (typeof v === 'string' && v.length > 40) texts.push(['campusJobs.js', v])
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  for (const v of Object.values(campus)) if (typeof v !== 'function') walk(v)
}

test('job fixture descriptions: every hit is a real contact', () => {
  const strip = (s) => s.replace(/<[^>]+>/g, ' ')
  for (const [f, raw] of texts) {
    const s = strip(raw)
    const hit = findContact(s)
    if (!hit) continue
    // A hit is fine only when the text really holds that contact.
    const real =
      (hit === 'email address' && /\S+@\S+\.[a-z]{2,}/i.test(s)) ||
      (hit === 'link' && /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|in|co\.in|org|net|info|biz)\b)/i.test(s)) ||
      (hit === 'phone number' && /[6-9]\d{4}[ -]?\d{5}|0\d{2,4}[ -]?\d{6,8}/.test(s))
    assert.ok(real, `${f}: false ${hit} in: ${s.slice(0, 160)}`)
  }
})

test('pay ranges are amounts, not phones (review 23 Dec)', () => {
  for (const t of ['Salary 70000-80000', 'Pay 60000 - 70000 a month', '70000 80000', 'CTC 9000-9500', '₹65,000 to ₹80,000']) {
    assert.equal(findContact(t), null, t)
  }
  for (const t of ['Call 98765-43210', 'WhatsApp 98765 43210', '+91 70000 80000', '9876543210']) {
    assert.equal(findContact(t), 'phone number', t)
  }
})
