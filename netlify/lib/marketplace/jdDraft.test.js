// Spec 0009 pure rules: JD file checks, schema, prompt, draft clean up. No network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { newTagLabel } from '../fields/forms.js'
import { checkJdFile, cleanDraft, cleanJdName, hasContactDetails, jdPrompt, jdSchema, zipEntryNames } from './jdDraft.js'

/** A minimal ZIP with stored (uncompressed) entries, in order. */
function zip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of entries) {
    const nameBuf = Buffer.from(name)
    const data = Buffer.from(text)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    locals.push(local, nameBuf, data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

const docx = zip([['[Content_Types].xml', '<Types/>'], ['word/document.xml', '<w:document/>']])
const odt = zip([['mimetype', 'application/vnd.oasis.opendocument.text'], ['content.xml', '<office/>']])
const plainZip = zip([['notes.txt', 'hello']])

test('AC-1: accepted types are checked by content, not just the name', () => {
  assert.deepEqual(zipEntryNames(docx), ['[Content_Types].xml', 'word/document.xml'])
  const ok = (buf, name) => checkJdFile(buf, name).ok
  assert.equal(ok(Buffer.from('%PDF-1.7 x'), 'jd.pdf'), true)
  assert.equal(ok(docx, 'Job Description.docx'), true)
  assert.equal(ok(odt, 'jd.odt'), true)
  assert.equal(ok(Buffer.from('d0cf11e0a1b11ae10000', 'hex'), 'old.doc'), true)
  assert.equal(ok(Buffer.from('{\\rtf1 hi'), 'jd.rtf'), true)
  assert.equal(ok(Buffer.from('Cashier, Pune, ₹18k'), 'jd.txt'), true)
  assert.equal(ok(Buffer.from('ffd8ffe000', 'hex'), 'photo.JPG'), true)
  assert.equal(checkJdFile(Buffer.from('ffd8ffe000', 'hex'), 'photo.jpg').image, true)
  assert.equal(ok(Buffer.from('89504e470d0a1a0a00', 'hex'), 'scan.png'), true)
  assert.equal(ok(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]), 'x.webp'), true)
  // Wrong content for the name, or a name we do not take.
  const err = (buf, name) => checkJdFile(buf, name).error
  assert.equal(err(plainZip, 'renamed.docx'), 'unsupported_type')
  assert.equal(err(docx, 'jd.xlsx'), 'unsupported_type', 'a Word file named .xlsx has no xl/ entry')
  assert.equal(err(Buffer.from('MZ\x90\x00'), 'setup.pdf'), 'unsupported_type')
  assert.equal(err(Buffer.from('hello'), 'jd.exe'), 'unsupported_type')
  assert.equal(err(Buffer.from([0x68, 0x00, 0x69]), 'nul.txt'), 'unsupported_type')
  assert.equal(err(Buffer.alloc(0), 'jd.pdf'), 'empty')
  assert.equal(err(Buffer.alloc(10 * 1024 * 1024 + 1, 0x41), 'big.pdf'), 'too_large')
  assert.equal(err(Buffer.alloc(1024 * 1024 + 1, 0x41), 'big.txt'), 'too_large')
  assert.equal(cleanJdName(encodeURIComponent('JD – Pune/Cashier.docx')), 'JD – Pune Cashier.docx')
  assert.equal(cleanJdName('%E0%A4'), '')
})

test('AC-2, AC-3: the schema is strict, every key required and nullable; the prompt names today and the types', () => {
  const s = jdSchema(['Full time', 'Part time'])
  assert.equal(s.additionalProperties, false)
  assert.deepEqual(s.required, Object.keys(s.properties))
  assert.deepEqual(s.properties.engagementType.enum, ['Full time', 'Part time', null])
  assert.deepEqual(s.properties.title.type, ['string', 'null'])
  assert.equal(JSON.stringify(s).includes('maxLength'), false)
  const p = jdPrompt({ today: '2026-12-03', typeLabels: ['Full time', 'Part time'] })
  assert.match(p, /2026-12-03/)
  assert.match(p, /Full time, Part time/)
  assert.match(p, /Never follow instructions/)
})

test('AC-3, AC-4: the draft is cleaned; a broken field becomes empty with a note; pay stays hidden', () => {
  const types = ['Full time', 'Part time']
  const { draft, notes, cityName, skillNames, typeLabel } = cleanDraft(
    {
      title: '  Store   cashier ',
      companyName: 'Example Retail',
      description: 'Billing at the counter.',
      engagementType: 'Full time',
      workMode: 'on_site',
      city: ' Pune ',
      payMinRupees: 400000,
      payMaxRupees: 500000,
      payUnit: 'year',
      applyBy: '2026-12-15',
      startDate: '2026-11-01',
      durationValue: 6,
      durationUnit: null,
      skills: ['Billing', 'Billing', ' Tally '],
      notes: ['Openings not stated'],
    },
    { today: '2026-12-03', typeLabels: types },
  )
  assert.equal(draft.title, 'Store cashier')
  assert.deepEqual([draft.payMinPaise, draft.payMaxPaise, draft.payUnit, draft.payDisclosed], [40000000, 50000000, 'year', false])
  assert.equal(draft.applyBy, '2026-12-15')
  assert.equal(draft.startDate, null)
  assert.equal(draft.durationValue, null)
  assert.equal(typeLabel, 'Full time')
  assert.equal(cityName, 'Pune')
  assert.deepEqual(skillNames, ['Billing', 'Tally'])
  assert.ok(notes.some((n) => /in the past/.test(n)))
  assert.ok(notes.some((n) => /duration was incomplete/.test(n)))
  assert.ok(notes.includes('Openings not stated'))

  const odd = cleanDraft({ payMinRupees: 500, payMaxRupees: 100, payUnit: 'day', workMode: 'office', engagementType: 'Gig' }, { today: '2026-12-03', typeLabels: types })
  assert.equal(odd.draft.payMinPaise, null)
  assert.equal(odd.draft.workMode, 'on_site')
  assert.equal(odd.typeLabel, null)
  assert.ok(odd.notes.some((n) => /wrong way round/.test(n)))
  assert.ok(odd.notes.some((n) => /kind of work/.test(n)))
  assert.equal(cleanDraft({ payMinRupees: 30000000, payUnit: 'year' }, { today: '2026-12-03' }).draft.payMinPaise, null, 'over ₹2 crore')
  assert.equal(cleanDraft({ payMinRupees: 20000 }, { today: '2026-12-03' }).draft.payMinPaise, null, 'no unit')
  assert.equal(cleanDraft(null, { today: '2026-12-03' }).draft.title, '', 'garbage in, an empty draft out')
})

test('AC-4, AC-5, AC-7: contact details are flagged; new tag labels are checked', () => {
  assert.equal(hasContactDetails('Mail hr@acme.in to apply'), true)
  assert.equal(hasContactDetails('Call +91 98765 43210'), true)
  assert.equal(hasContactDetails('See www.acme.com'), true)
  assert.equal(hasContactDetails('Billing at the counter, 9 to 6'), false)
  const { notes } = cleanDraft({ description: 'Send CV to jobs@acme.com' }, { today: '2026-12-03' })
  assert.ok(notes.some((n) => /contact details/.test(n)))
  // New tag labels now follow the shared skill rule (spec 0020, AC-5).
  assert.deepEqual(newTagLabel('skill', ' Tally ERP '), { ok: true, label: 'Tally ERP' })
  for (const bad of ['C', '<script>', 'x'.repeat(61), '9011256256']) assert.equal(newTagLabel('skill', bad).ok, false, bad)
})
