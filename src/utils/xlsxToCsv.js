// Excel to CSV in the browser (spec 0007, AC-24, call 9). The server never opens an Excel (zip) file:
// the HR person's browser reads the first sheet's cell values and uploads plain CSV, row for row.
//   - blank rows are kept, so row numbers in the error log match the sheet,
//   - dates become YYYY-MM-DD (read in UTC, so no day shift), numbers plain digits, booleans TRUE/FALSE,
//   - formulas are not evaluated (their last saved value is used), styles and HTML are ignored.
import { IMPORT_LIMITS, importErrorMessage } from '../../netlify/lib/marketplace/jobImportRules.js'

export class SheetError extends Error {
  constructor(code) {
    super(importErrorMessage(code))
    this.code = code
  }
}

const pad = (n) => String(n).padStart(2, '0')

/** One cell value as CSV text. */
export function cellText(v) {
  if (v == null) return ''
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return ''
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return ''
    // Whole numbers as plain digits, never 1e+21 (Excel stores big ids as numbers).
    return Number.isInteger(v) ? BigInt(v).toString() : String(v)
  }
  return String(v)
}

const quote = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** Rows of values (as sheet_to_json with header: 1 gives them) → CSV text. */
export function rowsToCsv(rows) {
  return rows.map((row) => row.map((v) => quote(cellText(v))).join(',')).join('\r\n')
}

/** An .xlsx File → CSV text. Throws SheetError with the same codes and words as the server. */
export async function xlsxFileToCsv(file) {
  if (file.size > IMPORT_LIMITS.maxBytes) throw new SheetError('file_too_large')
  const bytes = new Uint8Array(await file.arrayBuffer())
  // An .xlsx is a ZIP file: it must start with PK 03 04. Anything else (an old .xls, text renamed .xlsx) is refused.
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) throw new SheetError('file_type')
  const XLSX = await import('xlsx')
  let wb
  try {
    wb = XLSX.read(bytes, {
      type: 'array',
      cellDates: true,
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      sheetRows: IMPORT_LIMITS.maxRows + 2,
    })
  } catch {
    throw new SheetError('file_type')
  }
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw new SheetError('file_empty')
  // Read in UTC, so a date cell does not shift a day with the browser's time zone (SheetJS cellDates).
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, blankrows: true, defval: '', UTC: true })
  while (rows.length && rows[rows.length - 1].every((c) => cellText(c).trim() === '')) rows.pop()
  if (!rows.length) throw new SheetError('file_empty')
  if (Math.max(...rows.map((r) => r.length)) > IMPORT_LIMITS.maxColumns) throw new SheetError('too_many_columns')
  if (rows.length - 1 > IMPORT_LIMITS.maxRows) throw new SheetError('file_too_many_rows')
  return rowsToCsv(rows)
}
