// CSV a person opens in Excel or Sheets (spec 0007, AC-9). Pure.
// OWASP CSV injection: a cell starting with = + - @ tab CR LF (or their full width forms) can run as a
// formula, so it gets a leading apostrophe. Every field is quoted, inner quotes doubled, UTF 8 with a BOM.

const RISKY_START = /^[=+\-@\t\r\n＝＋－＠]/

/** One cell, quoted and made safe. */
export function csvCell(value) {
  let s = value == null ? '' : String(value)
  if (RISKY_START.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

/** A whole file: header row plus rows, CRLF line ends (what Excel expects), BOM first. */
export function toCsv(header, rows) {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
