// Spec 0005 rule 4 and AC-13: `npm run lint` fails a file that calls $queryRawUnsafe or $executeRawUnsafe.
// Uses the project's real eslint.config.js. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'

const eslint = new ESLint()

async function ruleHits(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages.filter((m) => m.ruleId === 'no-restricted-properties')
}

test('$queryRawUnsafe and $executeRawUnsafe fail lint in server, netlify and scripts code', async () => {
  for (const filePath of ['server/db/example.js', 'netlify/lib/marketplace/example.js', 'scripts/example.mjs']) {
    const hits = await ruleHits(
      'export async function f(prisma, id) {\n  await prisma.$queryRawUnsafe(`SELECT ${id}`)\n  await prisma.$executeRawUnsafe("DELETE FROM x")\n}\n',
      filePath,
    )
    assert.equal(hits.length, 2, filePath)
    assert.ok(hits.every((h) => h.severity === 2), `${filePath}: must be an error, not a warning`)
  }
})

test('the $queryRaw tagged template is allowed', async () => {
  const hits = await ruleHits('export const f = (prisma, id) => prisma.$queryRaw`SELECT ${id}`\n', 'server/db/example.js')
  assert.deepEqual(hits, [])
})
