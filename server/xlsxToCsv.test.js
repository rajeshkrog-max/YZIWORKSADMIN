// Spec 0007 AC-24: the browser's Excel to CSV step, run under Node with a workbook built in the test.
// Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { SheetError, cellText, rowsToCsv, xlsxFileToCsv } from '../src/utils/xlsxToCsv.js'
import { decodeCsv, readSheet } from '../netlify/lib/marketplace/jobImport.js'

function workbookFile(rows, name = 'jobs.xlsx') {
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true })
  // A formula cell with a saved value: the value is used, the formula is never run.
  ws.H2 = { t: 'n', v: 3, f: 'SUM(1,2)' }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Jobs')
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
  return new File([buf], name)
}

test('AC-24: an Excel sheet becomes the same CSV, dates without a day shift, blank rows kept', async () => {
  const file = workbookFile([
    ['title', 'company_name', 'description', 'engagement_type', 'work_mode', 'city', 'apply_by', 'openings', 'masked', 'pay_min'],
    ['Cashier', 'Fresh, Mart', 'Line one\nline two', 'Full time', 'On site', 'Pune', new Date(Date.UTC(2026, 11, 31)), 2, true, 150000],
    [],
    ['Rider', 'Zoom', 'Deliver', 'Part time', 'Remote', '', '', '', false, ''],
  ])
  const csv = await xlsxFileToCsv(file)
  const sheet = readSheet(decodeCsv(Buffer.from(csv, 'utf8')))
  assert.deepEqual(sheet.rows.map((r) => r.rowNumber), [2, 4], 'the blank Excel row keeps its number')
  const first = sheet.rows[0].cells
  assert.equal(first.company_name, 'Fresh, Mart')
  assert.equal(first.description, 'Line one\nline two')
  assert.equal(first.apply_by, '2026-12-31')
  assert.equal(first.masked, 'TRUE')
  assert.equal(first.pay_min, '150000')
  assert.equal(sheet.rows[1].cells.masked, 'FALSE')
})

test('AC-24: limits and broken files are refused in the browser with the server words', async () => {
  const many = [['title', 'company_name', 'description', 'engagement_type', 'work_mode', 'city']]
  for (let i = 0; i < 5001; i++) many.push([`T${i}`, 'Co', 'D', 'Full time', 'Remote', ''])
  await assert.rejects(xlsxFileToCsv(workbookFile(many)), (e) => e instanceof SheetError && e.code === 'file_too_many_rows')
  await assert.rejects(xlsxFileToCsv(new File([Buffer.from('not a zip at all')], 'x.xlsx')), (e) => e instanceof SheetError)
  assert.equal(cellText(1e21), '1000000000000000000000')
  assert.equal(rowsToCsv([['a"b', 'c']]), '"a""b",c')
})
