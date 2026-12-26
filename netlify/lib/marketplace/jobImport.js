// Bulk job import: read the CSV, check the headers, check every row (spec 0007, AC-4 to AC-8). Pure: the
// caller passes the tags and employers it loaded; server/db/jobImports.js does the writing.
//
// Row numbers are the spreadsheet's own: the header is row 1, the first data row is row 2, and blank
// rows keep their number but are skipped quietly. A failure reason names the column and the rule, never
// the cell's value (AC-6).
import { parse } from 'csv-parse/sync'
import { formErrors } from '../fields/parseForm.js'
import { jobForm, newTagLabel } from '../fields/forms.js'

import { cleanBlock, cleanLine, looseKey, nameKey } from './names.js'
import { ALL_HEADERS, IMPORT_LIMITS, MANDATORY_HEADERS } from './jobImportRules.js'
import { canonicalState } from './indianStates.js'
import { isValidPin, placeKey, suggestCityForPin } from './placeNames.js'

const IMPORT_COLUMN = { title: 'title', companyName: 'company_name', description: 'description', payMinPaise: 'pay_min', payMaxPaise: 'pay_max', openings: 'openings', experienceMinYears: 'experience_min_years', durationValue: 'duration_value', startDate: 'start_date', applyBy: 'apply_by' }

export class ImportFileError extends Error {
  /** code: file_type, file_encoding, file_empty, file_no_rows, file_too_many_rows, too_many_columns, missing_headers, duplicate_headers */
  constructor(code, headers = []) {
    super(code)
    this.name = 'ImportFileError'
    this.code = code
    this.headers = headers
  }
}

const HEADER_BY_KEY = new Map(ALL_HEADERS.map((h) => [looseKey(h), h]))

/** The bytes as text. NUL bytes mean binary (file_type); invalid UTF 8 means another encoding (file_encoding). */
export function decodeCsv(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer ?? [])
  if (bytes.length === 0) throw new ImportFileError('file_empty')
  if (bytes.includes(0)) throw new ImportFileError('file_type')
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ImportFileError('file_encoding')
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  if (!text.trim()) throw new ImportFileError('file_empty')
  return text
}

const isBlank = (cells) => cells.every((c) => !String(c ?? '').trim())

/**
 * The header map and the data rows. → { columns: [canonical|null], rows: [{ rowNumber, cells, extraCells }], warnings }
 * `cells` holds the canonical columns only; unknown columns are listed once in `warnings`.
 */
export function readSheet(text) {
  let records
  try {
    records = parse(text, { relax_column_count: true, relax_quotes: true, skip_empty_lines: false, bom: true })
  } catch {
    throw new ImportFileError('file_type')
  }
  if (!records.length || isBlank(records[0])) throw new ImportFileError('missing_headers', [...MANDATORY_HEADERS])
  const header = records[0]
  if (header.length > IMPORT_LIMITS.maxColumns) throw new ImportFileError('too_many_columns')

  const columns = []
  const seen = new Map()
  const duplicates = new Set()
  const unknown = []
  for (const raw of header) {
    const label = cleanLine(raw)
    const canonical = label ? HEADER_BY_KEY.get(looseKey(label)) ?? null : null
    if (canonical) {
      if (seen.has(canonical)) duplicates.add(canonical)
      seen.set(canonical, true)
    } else if (label) {
      unknown.push(label.slice(0, 60))
    }
    columns.push(canonical)
  }
  if (duplicates.size) throw new ImportFileError('duplicate_headers', [...duplicates])
  const missing = MANDATORY_HEADERS.filter((h) => !seen.has(h))
  if (missing.length) throw new ImportFileError('missing_headers', missing)

  const rows = []
  for (let i = 1; i < records.length; i++) {
    const record = records[i]
    if (isBlank(record)) continue
    const cells = {}
    columns.forEach((c, j) => {
      if (c) cells[c] = record[j] ?? ''
    })
    // A cell past the last header column that holds something means the row is longer than the header.
    const extraCells = record.slice(columns.length).some((c) => String(c ?? '').trim())
    rows.push({ rowNumber: i + 1, cells, extraCells })
  }
  if (!rows.length) throw new ImportFileError('file_no_rows')
  if (rows.length > IMPORT_LIMITS.maxRows) throw new ImportFileError('file_too_many_rows')
  return { columns, rows, warnings: unknown.length ? [`Ignored unknown columns: ${unknown.join(', ')}`] : [] }
}

// ---------------------------------------------------------------------------------------------
// Cell rules (AC-6)
// ---------------------------------------------------------------------------------------------

const TRUE_WORDS = new Set(['yes', 'y', 'true', '1'])
const FALSE_WORDS = new Set(['no', 'n', 'false', '0'])
const WORK_MODES = new Map([
  ['onsite', 'on_site'],
  ['remote', 'remote'],
  ['hybrid', 'hybrid'],
  ['any', 'any'],
])
const PAY_UNITS = new Set(['hour', 'day', 'week', 'month', 'year', 'project', 'task', 'shift'])
const DURATION_UNITS = new Set(['day', 'week', 'month', 'year'])
const MAX_RUPEES = 21_474_836 // paise must fit a Postgres integer
const LIMITS = { title: 120, company_name: 120, description: 10000, city: 80, skill: 60 }

/** A unit word, lower case, a plural s dropped ("Months" → "month"). */
const unitOf = (v) => looseKey(v).replace(/s$/, '')

function parseMasked(v) {
  const k = cleanLine(v).toLowerCase()
  if (!k) return { value: true }
  if (TRUE_WORDS.has(k)) return { value: true }
  if (FALSE_WORDS.has(k)) return { value: false }
  return { error: 'masked: use Yes, No or leave it blank' }
}

function parseRupees(v, column) {
  const s = cleanLine(v)
  if (!s) return { value: null }
  const m = /^₹?\s*(\d{1,3}(?:,\d{2,3})+|\d+)$/.exec(s)
  if (!m) return { error: `${column}: use whole rupees, for example 25000` }
  const rupees = Number(m[1].replace(/,/g, ''))
  if (!Number.isSafeInteger(rupees) || rupees > MAX_RUPEES) return { error: `${column}: amount is too large` }
  return { value: rupees * 100 }
}

function parseWhole(v, column, min, max) {
  const s = cleanLine(v)
  if (!s) return { value: null }
  if (!/^\d+$/.test(s)) return { error: `${column}: use a whole number` }
  const n = Number(s)
  if (n < min || n > max) return { error: `${column}: must be between ${min} and ${max}` }
  return { value: n }
}

/** YYYY-MM-DD or DD/MM/YYYY (India), a real calendar date. */
export function parseDateCell(v, column) {
  const s = cleanLine(v)
  if (!s) return { value: null }
  let y
  let mo
  let d
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (m) [, y, mo, d] = m
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) [, d, mo, y] = m
  else return { error: `${column}: use YYYY-MM-DD or DD/MM/YYYY` }
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const date = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return { error: `${column}: not a real date` }
  return { value: iso }
}

function lineField(v, column, max, { required = false } = {}) {
  const raw = String(v ?? '')
  if (raw.length > IMPORT_LIMITS.maxCellChars) return { error: `${column}: cell is too long` }
  const s = cleanLine(raw)
  if (!s) return required ? { error: `${column}: required` } : { value: null }
  if (s.length > max) return { error: `${column}: at most ${max} characters` }
  return { value: s }
}

function blockField(v, column, max) {
  const raw = String(v ?? '')
  if (raw.length > IMPORT_LIMITS.maxCellChars) return { error: `${column}: cell is too long` }
  const s = cleanBlock(raw)
  if (!s) return { error: `${column}: required` }
  if (s.length > max) return { error: `${column}: at most ${max.toLocaleString('en-IN')} characters` }
  return { value: s }
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

/**
 * Lookups, each a Map keyed as noted (inactive entries included, so they can fail a row):
 *   engagementTypes  looseKey(slug) and looseKey(label) → { id, active }
 *   cities, skills   nameKey(label) and nameKey(slug)  → { id, active }
 *   employers        nameKey(name)                     → { id, name, approvalStatus }
 *
 * → {
 *     valid: [{ rowNumber, key, data, engagementTypeTagId, employer: { id } | { newKey }, city: { id } | { newKey } | null,
 *               skills: [{ id } | { newKey }] }],
 *     failures: [{ row, reason }],
 *     newEmployers: Map(newKey → display name), newCities: Map(newKey → label), newSkills: Map(newKey → label),
 *   }
 * `key` is the duplicate key as the database computes it (call 14) for rows whose city is known; for a
 * new city it holds a placeholder that is only compared inside the file.
 */
export function validateRows(rows, lookups) {
  const valid = []
  const failures = []
  const newEmployers = new Map()
  const newCities = new Map()
  const newSkills = new Map()
  const keyToRow = new Map()

  for (const { rowNumber, cells, extraCells } of rows) {
    const errors = []
    const take = (result) => {
      if (result.error) errors.push(result.error)
      return result.value
    }
    if (extraCells) errors.push('row has more cells than the header has columns')

    const title = take(lineField(cells.title, 'title', LIMITS.title, { required: true }))
    const company = take(lineField(cells.company_name, 'company_name', LIMITS.company_name, { required: true }))
    const description = take(blockField(cells.description, 'description', LIMITS.description))

    const typeCell = cleanLine(cells.engagement_type)
    let engagementTypeTagId = null
    if (!typeCell) errors.push('engagement_type: required')
    else {
      const t = lookups.engagementTypes.get(looseKey(typeCell))
      if (!t || !t.active) errors.push('engagement_type: not one of the ten engagement types')
      else engagementTypeTagId = t.id
    }

    const modeCell = cleanLine(cells.work_mode)
    const workMode = modeCell ? WORK_MODES.get(looseKey(modeCell)) : undefined
    if (!modeCell) errors.push('work_mode: required')
    else if (!workMode) errors.push('work_mode: use On site, Remote, Hybrid or Any')

    const rawPin = cleanLine(cells.pincode).replace(/\s/g, '')
    let pinCode = null
    let pinRows = null
    let pinStates = null
    if (rawPin) {
      if (!isValidPin(rawPin)) {
        errors.push('pincode: use a valid 6 digit PIN code')
      } else if (lookups.postalCodes) {
        const foundPin = lookups.postalCodes.get(rawPin)
        if (!foundPin?.length) {
          errors.push('pincode: not found in the PIN directory')
        } else {
          pinCode = rawPin
          pinRows = foundPin
          pinStates = new Set(foundPin.map((r) => r.state))
        }
      } else {
        pinCode = rawPin
      }
    }

    const rawState = cleanLine(cells.state)
    let stateFilter = null
    if (rawState) {
      const canon = canonicalState(rawState)
      if (!canon) errors.push('state: not a recognised Indian State or Union Territory')
      else stateFilter = canon
    }

    if (pinStates && stateFilter && !pinStates.has(stateFilter)) {
      errors.push('pincode: does not match the state column')
    }

    const cityLabel = take(lineField(cells.city, 'city', LIMITS.city))
    let city = null
    let cityKey = 'remote'
    if (lookups.cityList) {
      // Spec 0011 AC-6: match against official town list by name or alias; never create new cities.
      const allowedStates = stateFilter ? new Set([stateFilter]) : pinStates
      if (!cityLabel) {
        if (workMode && workMode !== 'remote') {
          if (pinRows && pinStates?.size === 1) {
            const st = [...pinStates][0]
            const stateCities = lookups.cityList.filter((c) => c.active && c.state === st)
            const sug = suggestCityForPin({ pinRows, stateCities })
            if (sug) {
              city = { id: sug.id }
              cityKey = sug.id
            } else {
              errors.push('city: required when the PIN code does not suggest a unique town')
            }
          } else {
            errors.push('city: required unless work_mode is Remote')
          }
        }
      } else {
        const ck = placeKey(cityLabel)
        let matches = lookups.cityList.filter(
          (c) => placeKey(c.label) === ck || placeKey(c.slug) === ck || (c.searchAliases ?? []).some((a) => placeKey(a) === ck),
        )
        if (allowedStates) {
          const narrowed = matches.filter((c) => c.state && allowedStates.has(c.state))
          if (narrowed.length) matches = narrowed
          else if (matches.length && pinStates && !stateFilter) {
            errors.push('pincode: does not match the city state')
            matches = []
          } else if (matches.length && stateFilter) {
            errors.push('city: not found in that state')
            matches = []
          }
        }
        const activeMatches = matches.filter((c) => c.active)
        if (matches.length > 0 && activeMatches.length === 0) {
          errors.push('city: this city is switched off in the tag list')
        } else if (activeMatches.length === 1) {
          const picked = activeMatches[0]
          if (pinStates && picked.state && !pinStates.has(picked.state)) {
            errors.push('pincode: does not match the city state')
          } else {
            city = { id: picked.id }
            cityKey = picked.id
          }
        } else if (activeMatches.length > 1) {
          errors.push('city: found in more than one state; add state or pincode')
        } else if (!errors.some((e) => e.startsWith('pincode:') || e.startsWith('city:'))) {
          errors.push('city: not in the town list')
        }
      }
    } else if (!cityLabel) {
      if (workMode && workMode !== 'remote') errors.push('city: required unless work_mode is Remote')
    } else {
      const found = lookups.cities.get(nameKey(cityLabel))
      if (found && !found.active) errors.push('city: this city is switched off in the tag list')
      else if (found) {
        city = { id: found.id }
        cityKey = found.id
      } else {
        city = { newKey: nameKey(cityLabel), label: cityLabel }
        cityKey = `new:${nameKey(cityLabel)}`
      }
    }

    const masked = take(parseMasked(cells.masked))
    const payMinPaise = take(parseRupees(cells.pay_min, 'pay_min'))
    const payMaxPaise = take(parseRupees(cells.pay_max, 'pay_max'))
    const unitCell = cleanLine(cells.pay_unit)
    const payUnit = unitCell ? unitOf(unitCell) : null
    if (payUnit && !PAY_UNITS.has(payUnit)) errors.push('pay_unit: use hour, day, week, month, year, project, task or shift')
    if ((payMinPaise != null || payMaxPaise != null) && !payUnit) errors.push('pay_unit: required when pay is given')
    if (payMinPaise != null && payMaxPaise != null && payMinPaise > payMaxPaise) errors.push('pay_min: must not be more than pay_max')

    const openings = take(parseWhole(cells.openings, 'openings', 1, 32767))
    const experienceMinYears = take(parseWhole(cells.experience_min_years, 'experience_min_years', 0, 60))
    const durationValue = take(parseWhole(cells.duration_value, 'duration_value', 1, 32767))
    const durationCell = cleanLine(cells.duration_unit)
    const durationUnit = durationCell ? unitOf(durationCell) : null
    if (durationUnit && !DURATION_UNITS.has(durationUnit)) errors.push('duration_unit: use day, week, month or year')
    if ((durationValue == null) !== (durationUnit == null)) errors.push('duration_value and duration_unit: give both or neither')
    const startDate = take(parseDateCell(cells.start_date, 'start_date'))
    const applyBy = take(parseDateCell(cells.apply_by, 'apply_by'))

    const skills = []
    const skillCell = String(cells.skills ?? '')
    if (skillCell.length > IMPORT_LIMITS.maxCellChars) errors.push('skills: cell is too long')
    else {
      // One per skill, the first spelling wins ("Billing; billing" → "Billing").
      const firstByKey = new Map()
      for (const l of skillCell.split(/[;,]/).map(cleanLine).filter(Boolean)) if (!firstByKey.has(nameKey(l))) firstByKey.set(nameKey(l), l)
      const labels = [...firstByKey.values()]
      if (labels.length > IMPORT_LIMITS.maxSkills) errors.push(`skills: at most ${IMPORT_LIMITS.maxSkills}`)
      else if (labels.some((l) => l.length > LIMITS.skill)) errors.push(`skills: each at most ${LIMITS.skill} characters`)
      else {
        for (const label of labels) {
          const found = lookups.skills.get(nameKey(label))
          if (found && !found.active) {
            errors.push('skills: a skill is switched off in the tag list')
            break
          }
          skills.push(found ? { id: found.id } : { newKey: nameKey(label), label })
        }
      }
    }

    // Spec 0020 (AC-13): the same field rules as the HR job editor; the reason names the column, never the value.
    const ruleValues = { title, companyName: company, description, payMinPaise, payMaxPaise, openings, experienceMinYears, durationValue, startDate, applyBy }
    const present = Object.keys(ruleValues).filter((k) => ruleValues[k] != null && ruleValues[k] !== '')
    const ruleErrors = formErrors(jobForm, ruleValues, { keys: present })
    for (const [k, message] of Object.entries(ruleErrors)) errors.push(`${IMPORT_COLUMN[k] ?? k}: ${message}`)
    if (city?.newKey) {
      const rule = newTagLabel('city', city.label)
      if (!rule.ok) errors.push(`city: ${rule.message}`)
    }
    for (const sk of skills) {
      if (!sk.newKey) continue
      const rule = newTagLabel('skill', sk.label)
      if (!rule.ok) {
        errors.push(`skills: ${rule.message}`)
        break
      }
    }

    let employer = null
    if (company) {
      const found = lookups.employers.get(nameKey(company))
      if (found && found.approvalStatus !== 'approved') errors.push('company_name: this employer is not approved')
      else employer = found ? { id: found.id } : { newKey: nameKey(company), name: company }
    }

    if (errors.length) {
      failures.push({ row: rowNumber, reason: errors.join('; ') })
      continue
    }

    // Duplicates inside the file are judged against earlier valid rows only.
    const key = `${nameKey(company)}|${nameKey(title)}|${cityKey}`
    if (keyToRow.has(key)) {
      failures.push({ row: rowNumber, reason: `Duplicate of row ${keyToRow.get(key)}` })
      continue
    }

    // New tags are capped per import; a row that would pass the cap fails, nothing is half made.
    const wantCities = city?.newKey && !newCities.has(city.newKey) ? [city] : []
    const wantSkills = skills.filter((s) => s.newKey && !newSkills.has(s.newKey))
    if (newCities.size + newSkills.size + wantCities.length + wantSkills.length > IMPORT_LIMITS.maxNewTags) {
      failures.push({ row: rowNumber, reason: `too many new cities or skills in one file (at most ${IMPORT_LIMITS.maxNewTags})` })
      continue
    }
    for (const c of wantCities) newCities.set(c.newKey, c.label)
    for (const s of wantSkills) newSkills.set(s.newKey, s.label)
    if (employer?.newKey && !newEmployers.has(employer.newKey)) newEmployers.set(employer.newKey, employer.name)

    keyToRow.set(key, rowNumber)
    valid.push({
      rowNumber,
      key,
      engagementTypeTagId,
      employer: employer.id ? { id: employer.id } : { newKey: employer.newKey },
      city: city ? (city.id ? { id: city.id } : { newKey: city.newKey }) : null,
      skills: skills.map((s) => (s.id ? { id: s.id } : { newKey: s.newKey })),
      data: {
        title,
        description,
        workMode,
        pinCode,
        masked,
        payMinPaise,
        payMaxPaise,
        payUnit,
        openings,
        experienceMinYears,
        durationValue,
        durationUnit,
        startDate,
        applyBy,
      },
    })
  }
  failures.sort((a, b) => a.row - b.row)
  return { valid, failures, newEmployers, newCities, newSkills }
}

/** The database's duplicate key (call 14) for a company name, a title and a city tag id (or null). */
export function dbDedupeKey(companyName, title, cityTagId) {
  return `${nameKey(companyName)}|${nameKey(title)}|${cityTagId ?? 'remote'}`
}

/** The first five failures by row number, for the one message (AC-8). */
export const topFailures = (failures) => [...failures].sort((a, b) => a.row - b.row).slice(0, 5)
