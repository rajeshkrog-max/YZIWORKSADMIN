// Spec 0020: `npm run lint` fails a file that copies the two old field regexes instead of using the shared
// kinds, everywhere except netlify/lib/fields/. Uses the project's real eslint.config.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'

const eslint = new ESLint()
const CODE = 'export const a = (v) => /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v)\nexport const b = (v) => /^[6-9]\\d{9}$/.test(v)\n'

async function hits(filePath) {
  const [result] = await eslint.lintText(CODE, { filePath })
  return result.messages.filter((m) => m.ruleId === 'no-restricted-syntax')
}

test('the old email and phone regex copies fail lint in browser, server, netlify and scripts code', async () => {
  for (const filePath of ['src/components/Example.jsx', 'server/example.js', 'netlify/functions/example.js', 'scripts/example.mjs']) {
    const found = await hits(filePath)
    assert.equal(found.length, 2, filePath)
    assert.ok(found.every((h) => h.severity === 2), `${filePath}: must be an error`)
  }
})

test('the shared fields folder may hold them', async () => {
  assert.deepEqual(await hits('netlify/lib/fields/example.js'), [])
})
