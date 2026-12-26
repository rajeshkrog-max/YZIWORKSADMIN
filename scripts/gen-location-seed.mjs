// Generates the Spec 0011 location seed migrations from the official Urban Localbody & Post Office CSVs:
//   - prisma/migrations/20261226000100_seed_urban_localbodies/migration.sql
//   - prisma/migrations/20261226000200_seed_postal_codes/migration.sql
//
// Usage: node scripts/gen-location-seed.mjs <folder-containing-csvs>
// Expects `Urban_Localbody_Records.csv` and `Post_Office_Records.csv` inside that folder.
// Raw CSVs are NOT committed to the repo; only the idempotent SQL migrations are.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { INDIAN_CITIES } from '../netlify/lib/marketplace/indianCities.js'
import { canonicalState } from '../netlify/lib/marketplace/indianStates.js'
import { cleanLocalbodyName, isValidPin, placeKey, titleDistrict } from '../netlify/lib/marketplace/placeNames.js'
import { CITY_OVERRIDES, SKIP_LOCALBODY_CODES } from '../netlify/lib/marketplace/cityOverrides.js'
import { tagSlug } from '../netlify/lib/marketplace/names.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const INPUT_DIR = process.argv[2]
if (!INPUT_DIR) {
  console.error('Usage: node scripts/gen-location-seed.mjs <folder-containing-csvs>')
  process.exit(1)
}

const ULB_FILE = path.join(INPUT_DIR, 'Urban_Localbody_Records.csv')
const PO_FILE = path.join(INPUT_DIR, 'Post_Office_Records.csv')

function parseCsvLine(line) {
  const out = []
  let cur = ''
  let inQ = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"'
        i++
      } else inQ = !inQ
    } else if (c === ',' && !inQ) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out
}

const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`
const sqlTextArr = (arr) =>
  arr.length ? `ARRAY[${arr.map(sqlStr).join(',')}]::text[]` : `ARRAY[]::text[]`

function readCsv(filePath) {
  const txt = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
  const lines = txt.split(/\r?\n/).filter(Boolean)
  const header = parseCsvLine(lines[0]).map((h) => h.trim())
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    rows.push(parseCsvLine(lines[i]))
  }
  return { header, rows }
}

// ---------------------------------------------------------------------------------------------
// 1. Parse Urban Localbody Records & verify all 220 seeded cities
// ---------------------------------------------------------------------------------------------
const ulbCsv = readCsv(ULB_FILE)
const ulbCol = (name) => {
  const i = ulbCsv.header.findIndex((h) => h.toLowerCase() === name.toLowerCase())
  if (i < 0) throw new Error(`Missing column "${name}" in ${ULB_FILE}`)
  return i
}
const uStateIdx = ulbCol('State Name')
const uCodeIdx = ulbCol('Localbody Code')
const uNameIdx = ulbCol('Official Localbody Name')
const uTypeIdx = ulbCol('Localbody Type Name')

const ulbs = new Map()
let ulbSkippedState = 0
for (const r of ulbCsv.rows) {
  const code = (r[uCodeIdx] || '').trim()
  if (!code || SKIP_LOCALBODY_CODES.has(code)) continue
  const state = canonicalState(r[uStateIdx])
  if (!state) {
    if (String(r[uStateIdx] ?? '').trim() && String(r[uStateIdx]).trim().toUpperCase() !== 'NA') {
      throw new Error(`Unknown state spelling in ULB file: "${r[uStateIdx]}"`)
    }
    ulbSkippedState++
    continue
  }
  if (!ulbs.has(code)) {
    const rawName = (r[uNameIdx] || '').trim()
    const cleanName = cleanLocalbodyName(rawName)
    const typeName = (r[uTypeIdx] || '').trim()
    ulbs.set(code, { code, state, rawName, label: cleanName, typeName })
  }
}

// Match every seeded city in INDIAN_CITIES to either one LGD code or keepStandalone.
const matchedSeeded = [] // { slug, label, state, code: string|null, aliases: string[] }
const usedCodes = new Set()
const ulbList = [...ulbs.values()]
const errors = []

for (const [label, state] of INDIAN_CITIES) {
  const key = `${label}|${state}`
  const ov = CITY_OVERRIDES[key]
  const slug = tagSlug(label)
  const extraAliases = new Set((ov?.aliases ?? []).map(placeKey).filter((a) => a && a !== placeKey(label)))

  if (ov?.keepStandalone) {
    matchedSeeded.push({ slug, label, state, code: null, aliases: [...extraAliases] })
    continue
  }
  if (ov?.code) {
    const target = ulbs.get(ov.code)
    if (!target) {
      errors.push(`Override code ${ov.code} for "${key}" not found in ULB file`)
      continue
    }
    if (usedCodes.has(ov.code)) {
      errors.push(`Override code ${ov.code} for "${key}" already matched to another seeded city`)
      continue
    }
    usedCodes.add(ov.code)
    const rawKey = placeKey(target.rawName)
    const cleanKey = placeKey(target.label)
    if (rawKey && rawKey !== placeKey(label)) extraAliases.add(rawKey)
    if (cleanKey && cleanKey !== placeKey(label)) extraAliases.add(cleanKey)
    matchedSeeded.push({ slug, label, state, code: ov.code, aliases: [...extraAliases] })
    continue
  }
  // Auto-match by exact state + placeKey(name)
  const hits = ulbList.filter((u) => u.state === state && placeKey(u.label) === placeKey(label) && !usedCodes.has(u.code))
  if (hits.length === 1) {
    usedCodes.add(hits[0].code)
    matchedSeeded.push({ slug, label, state, code: hits[0].code, aliases: [...extraAliases] })
  } else {
    errors.push(`Seeded city "${key}" had ${hits.length} matches (${hits.map((h) => `${h.code}:${h.rawName}`).join(', ')}); add to cityOverrides.js`)
  }
}
if (errors.length) {
  console.error('Seeded city verification failed:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}

// Reserve seeded slugs so no new town collides with a seeded city.
const usedSlugs = new Set(matchedSeeded.map((c) => c.slug))
const newTowns = []
for (const u of ulbList.sort((a, b) => a.state.localeCompare(b.state) || a.label.localeCompare(b.label) || a.code.localeCompare(b.code))) {
  if (usedCodes.has(u.code)) continue
  const baseSlug = tagSlug(u.label) || `town_${u.code}`
  let slug = baseSlug
  if (usedSlugs.has(slug)) slug = `${baseSlug}_${tagSlug(u.state)}`
  if (usedSlugs.has(slug)) slug = `${baseSlug}_${tagSlug(u.state)}_${u.code}`
  usedSlugs.add(slug)
  const aliases = new Set()
  const rk = placeKey(u.rawName)
  const lk = placeKey(u.label)
  if (rk && rk !== lk) aliases.add(rk)
  newTowns.push({ code: u.code, slug, label: u.label, state: u.state, aliases: [...aliases] })
}

// Write ULB migration (idempotent: never undoes a rename, merge, or active=false)
const ulbDir = path.join(ROOT, 'prisma/migrations/20261226000100_seed_urban_localbodies')
fs.mkdirSync(ulbDir, { recursive: true })
const ulbSql = [
  `-- Spec 0011 AC-1: Link the 220 seeded cities to official LGD codes + add aliases, and insert ${newTowns.length} urban local bodies.`,
  `-- Generated by scripts/gen-location-seed.mjs. Idempotent: never changes label, slug or active on existing tags.`,
  `-- Source: Local Government Directory (Ministry of Panchayati Raj) Urban Localbody Records.`,
  '',
  '-- 1) Link seeded cities (by slug, preserving id, slug, label and active state).',
]

for (const c of matchedSeeded) {
  const sets = []
  if (c.code) sets.push(`"source_code" = COALESCE("source_code", ${sqlStr(c.code)})`)
  if (c.aliases.length) {
    sets.push(`"search_aliases" = ARRAY(SELECT DISTINCT unnest("search_aliases" || ${sqlTextArr(c.aliases)}))`)
  }
  if (!sets.length) continue
  ulbSql.push(`UPDATE "tags" SET ${sets.join(', ')} WHERE "kind" = 'city' AND "slug" = ${sqlStr(c.slug)};`)
}

ulbSql.push('')
ulbSql.push(`-- 2) Insert ${newTowns.length} urban local bodies (skip if source_code or (kind, slug) already exists).`)
const TOWN_BATCH = 250
for (let i = 0; i < newTowns.length; i += TOWN_BATCH) {
  const batch = newTowns.slice(i, i + TOWN_BATCH)
  ulbSql.push(
    `INSERT INTO "tags" ("id", "kind", "slug", "label", "state", "source_code", "search_aliases", "active", "sort_order", "created_at", "updated_at") VALUES`,
  )
  ulbSql.push(
    batch
      .map(
        (t) =>
          `  (gen_random_uuid(), 'city', ${sqlStr(t.slug)}, ${sqlStr(t.label)}, ${sqlStr(t.state)}, ${sqlStr(t.code)}, ${sqlTextArr(t.aliases)}, true, 0, now(), now())`,
      )
      .join(',\n') +
      '\nON CONFLICT DO NOTHING;',
  )
  ulbSql.push('')
}

const ulbOut = path.join(ulbDir, 'migration.sql')
fs.writeFileSync(ulbOut, ulbSql.join('\n'), 'utf8')

// ---------------------------------------------------------------------------------------------
// 2. Parse Post Office Records → postal_codes
// ---------------------------------------------------------------------------------------------
const poCsv = readCsv(PO_FILE)
const poCol = (name) => {
  const i = poCsv.header.findIndex((h) => h.toLowerCase() === name.toLowerCase())
  if (i < 0) throw new Error(`Missing column "${name}" in ${PO_FILE}`)
  return i
}
const pPinIdx = poCol('Pincode')
const pStateIdx = poCol('State Name')
const pDistIdx = poCol('District Name')
const pOfficeIdx = poCol('Post Office Name')

const poMap = new Map() // "pin|state|district" -> { pin, state, district, offices: Set }
let poSkippedPin = 0
let poSkippedState = 0
let poEmptyDist = 0

for (const r of poCsv.rows) {
  const pin = (r[pPinIdx] || '').trim()
  if (!isValidPin(pin)) {
    poSkippedPin++
    continue
  }
  const rawState = (r[pStateIdx] || '').trim()
  const state = canonicalState(rawState)
  if (!state) {
    if (rawState && rawState.toUpperCase() !== 'NA') {
      throw new Error(`Unknown state spelling in Post Office file: "${rawState}"`)
    }
    poSkippedState++
    continue
  }
  const district = titleDistrict(r[pDistIdx])
  if (!district) poEmptyDist++
  const office = (r[pOfficeIdx] || '').trim().replace(/\s+/g, ' ')
  const k = `${pin}|${state}|${district}`
  if (!poMap.has(k)) poMap.set(k, { pin, state, district, offices: new Set() })
  if (office && office.toUpperCase() !== 'NA') poMap.get(k).offices.add(office)
}

const poRows = [...poMap.values()].sort(
  (a, b) => a.pin.localeCompare(b.pin) || a.state.localeCompare(b.state) || a.district.localeCompare(b.district),
)

const poDir = path.join(ROOT, 'prisma/migrations/20261226000200_seed_postal_codes')
fs.mkdirSync(poDir, { recursive: true })
const poSql = [
  `-- Spec 0011 AC-1: Replace postal_codes with ${poRows.length} (pin_code, state, district) rows.`,
  `-- Generated by scripts/gen-location-seed.mjs. Source: Department of Posts All India Pincode Directory.`,
  `DELETE FROM "postal_codes";`,
  '',
]
const PO_BATCH = 500
for (let i = 0; i < poRows.length; i += PO_BATCH) {
  const batch = poRows.slice(i, i + PO_BATCH)
  poSql.push(`INSERT INTO "postal_codes" ("pin_code", "state", "district", "office_names") VALUES`)
  poSql.push(
    batch
      .map((r) => `  (${sqlStr(r.pin)}, ${sqlStr(r.state)}, ${sqlStr(r.district)}, ${sqlTextArr([...r.offices].sort())})`)
      .join(',\n') + ';',
  )
  poSql.push('')
}

const poOut = path.join(poDir, 'migration.sql')
fs.writeFileSync(poOut, poSql.join('\n'), 'utf8')

console.log(`Seeded cities linked: ${matchedSeeded.filter((c) => c.code).length} (${matchedSeeded.filter((c) => !c.code).length} standalone)`)
console.log(`New urban local bodies written: ${newTowns.length} (skipped empty/NA state rows: ${ulbSkippedState})`)
console.log(`Postal code rows written: ${poRows.length} (skipped bad PIN: ${poSkippedPin}, skipped NA/empty state: ${poSkippedState}, empty district rows kept: ${poEmptyDist})`)
console.log(`Wrote:\n  ${ulbOut}\n  ${poOut}`)
