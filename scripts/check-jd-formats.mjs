// Spec 0009 AC-1: confirm once, against the real OpenAI API, that every JD format we accept is read.
// Run by hand where OPENAI_API_KEY is set (for example on the server):
//
//   node scripts/check-jd-formats.mjs [folder]
//
// It makes small .txt, .md, .csv, .tsv and .rtf samples itself, then tries every file in the folder
// (default: scripts/jd-samples/, put sample .pdf .docx .doc .dot .odt .xlsx .xls .pptx .ppt .jpg .png .webp
// there; synthetic JDs only, never a client's real JD). Prints one line per file: ok, or the API error.
// Drop any format that fails from JD_FORMATS in netlify/lib/marketplace/jdDraft.js before shipping.
import fs from 'node:fs/promises'
import path from 'node:path'
import { checkJdFile, jdPrompt, jdSchema } from '../netlify/lib/marketplace/jdDraft.js'
import { generateDraftFromInput } from '../netlify/lib/openai.js'

const folder = path.resolve(process.argv[2] ?? 'scripts/jd-samples')
const SAMPLE = 'Store cashier at Example Retail, Pune. Full time, on site. Pay 18,000 to 22,000 a month. Apply by 31 Dec 2026. Skills: billing, customer care.'
const made = {
  'sample.txt': SAMPLE,
  'sample.md': `# Store cashier\n\n${SAMPLE}`,
  'sample.csv': `field,value\ntitle,Store cashier\ncity,Pune\npay,18000-22000 a month\n`,
  'sample.tsv': `field\tvalue\ntitle\tStore cashier\ncity\tPune\n`,
  // A WordPad style RTF. A bare `{\rtf1\ansi text}` is accepted but its text is not read (4 Dec 2026 run).
  'sample.rtf': `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil\\fcharset0 Calibri;}}\r\n\\viewkind4\\uc1\\pard\\f0\\fs22 ${SAMPLE}\\par\r\n}`,
}
await fs.mkdir(folder, { recursive: true })
for (const [name, text] of Object.entries(made)) await fs.writeFile(path.join(folder, name), text)

const types = ['Full time', 'Part time', 'Internship', 'Freelance', 'Temporary', 'Contract', 'Project', 'Task', 'Shift', 'Hyperlocal']
const prompt = jdPrompt({ today: new Date().toISOString().slice(0, 10), typeLabels: types })
const schema = jdSchema(types)
for (const name of (await fs.readdir(folder)).sort()) {
  const buf = await fs.readFile(path.join(folder, name))
  const kind = checkJdFile(buf, name)
  if (!kind.ok) {
    console.log(`${name}: refused by our check (${kind.error})`)
    continue
  }
  const input = kind.image
    ? { image: { mimeType: kind.mime, base64: buf.toString('base64') } }
    : { file: { filename: name, mimeType: kind.mime, base64: buf.toString('base64') } }
  try {
    const out = await generateDraftFromInput({ prompt, schema, ...input })
    console.log(`${name}: ok (title: ${out.title ?? 'none'})`)
  } catch (err) {
    console.log(`${name}: FAILED ${String(err.message).slice(0, 200)}`)
  }
}
