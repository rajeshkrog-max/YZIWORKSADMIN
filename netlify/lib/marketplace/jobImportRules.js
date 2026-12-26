// Bulk job import limits, columns and file level messages (spec 0007, AC-4, AC-5, AC-24).
// Browser safe (no Node APIs): the HR import page uses the same limits and words before uploading.

export const IMPORT_LIMITS = Object.freeze({
  maxBytes: 5 * 1024 * 1024,
  maxRows: 5000,
  maxColumns: 40,
  maxCellChars: 20000,
  maxNewTags: 50,
  maxSkills: 20,
  maxFileName: 120,
})

export const MANDATORY_HEADERS = Object.freeze(['title', 'company_name', 'description', 'engagement_type', 'work_mode', 'city'])
export const OPTIONAL_HEADERS = Object.freeze([
  'masked',
  'pincode',
  'state',
  'pay_min',
  'pay_max',
  'pay_unit',
  'openings',
  'start_date',
  'duration_value',
  'duration_unit',
  'apply_by',
  'skills',
  'experience_min_years',
])
export const ALL_HEADERS = Object.freeze([...MANDATORY_HEADERS, ...OPTIONAL_HEADERS])

/** The words shown for a refused file. `list` fills the column names where a message names them. */
export function importErrorMessage(code, list = []) {
  const names = list.join(', ')
  switch (code) {
    case 'file_type':
      return "This file can't be read as a CSV or Excel sheet. Save it as CSV UTF-8 or .xlsx and try again."
    case 'file_encoding':
      return "This CSV isn't saved as UTF-8. In Excel choose Save As, then CSV UTF-8 (Comma delimited), and try again."
    case 'file_empty':
      return 'The file is empty.'
    case 'file_no_rows':
      return 'The file has a header row but no jobs under it.'
    case 'file_too_many_rows':
      return `The file has more than ${IMPORT_LIMITS.maxRows.toLocaleString('en-IN')} jobs. Split it into smaller files.`
    case 'too_many_columns':
      return `The file has more than ${IMPORT_LIMITS.maxColumns} columns.`
    case 'missing_headers':
      return `The first row is missing these columns: ${names}.`
    case 'duplicate_headers':
      return `These columns appear more than once in the first row: ${names}.`
    case 'file_too_large':
      return 'The file is larger than 5 MB.'
    case 'import_busy':
      return 'Another import is running. Try again in a minute.'
    default:
      return 'The file could not be imported.'
  }
}

/** The file name as stored: no path, no control characters, at most 120 characters. Kind from the extension. */
export function cleanUploadName(name) {
  const base = String(name ?? '')
    .split(/[\\/]/)
    .pop()
    // eslint-disable-next-line no-control-regex -- control characters are stripped from file names
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, IMPORT_LIMITS.maxFileName)
  const m = /\.(csv|xlsx)$/i.exec(base)
  return m ? { name: base, kind: m[1].toLowerCase() } : null
}
