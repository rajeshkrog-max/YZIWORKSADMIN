import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseFeedFilters } from './filters.js'

const parse = (qs) => parseFeedFilters(new URLSearchParams(qs))
const UUID = '0190aaaa-bbbb-7ccc-8ddd-eeeeffff0000'

test('no filters gives the default page', () => {
  assert.deepEqual(parse(''), { ok: true, filters: {}, limit: 20, cursor: null })
})

test('words are lower cased, split and limited to five', () => {
  const r = parse('q=React%20%20Developer%20a%20b%20c%20d%20e')
  assert.equal(r.ok, true)
  assert.deepEqual(r.filters.words, ['react', 'developer', 'a', 'b', 'c'])
})

test('a one letter or very long search is refused', () => {
  assert.deepEqual(parse('q=a'), { ok: false, field: 'q' })
  assert.deepEqual(parse(`q=${'x'.repeat(81)}`), { ok: false, field: 'q' })
})

test('lists accept commas and repeats, remove duplicates, and refuse unknown or private values', () => {
  const r = parse('source=remotive,arbeitnow&source=remotive&category=software&type=full_time')
  assert.equal(r.ok, true)
  assert.deepEqual(r.filters.source, ['remotive', 'arbeitnow'])
  assert.deepEqual(parse('source=oneemt'), { ok: false, field: 'source' })
  assert.deepEqual(parse('source=nope'), { ok: false, field: 'source' })
  assert.deepEqual(parse('category=nope'), { ok: false, field: 'category' })
  assert.deepEqual(parse('type=nope'), { ok: false, field: 'type' })
})

test('tab maps public list names to internal sources and refuses unknown tabs', () => {
  assert.deepEqual(parse('tab=yzi').filters.source, ['oneemt'])
  assert.ok(parse('tab=web').filters.source.includes('remotive'))
  assert.ok(!parse('tab=web').filters.source.includes('oneemt'))
  assert.deepEqual(parse('tab=nope'), { ok: false, field: 'tab' })
})

test('workplace, posted, limit and cursor are checked', () => {
  assert.equal(parse('workplace=remote&posted=7d&limit=50').ok, true)
  assert.deepEqual(parse('workplace=maybe'), { ok: false, field: 'workplace' })
  assert.deepEqual(parse('posted=1y'), { ok: false, field: 'posted' })
  assert.deepEqual(parse('limit=1000'), { ok: false, field: 'limit' })
  assert.deepEqual(parse('limit=abc'), { ok: false, field: 'limit' })
  assert.deepEqual(parse('cursor=not-an-id'), { ok: false, field: 'cursor' })
  assert.equal(parse(`cursor=${UUID}`).cursor, UUID)
})
