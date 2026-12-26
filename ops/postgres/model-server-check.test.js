// Spec 0006, AC-18: the server concurrency check must never run against the live tables. These cases
// prove its two refusals without a database (the full check runs on the server). Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT = path.join(here, 'model-server-check.mjs')
const APP = path.resolve(here, '../..')
const check = (args, env = {}) =>
  run(process.execPath, [SCRIPT, '--app', APP, ...args], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } }).then(
    () => ({ code: 0, out: '' }),
    (e) => ({ code: e.code, out: (e.stdout ?? '') + (e.stderr ?? '') }),
  )

test('refuses any schema that is not a throwaway check_* schema, before connecting', async () => {
  for (const schema of ['public', 'check', 'Check_X', 'check_0006;drop', 'yzi']) {
    const { code, out } = await check(['--schema', schema], { MARKETPLACE_DATABASE_URL: 'postgresql://nobody@127.0.0.1:1/none' })
    assert.equal(code, 2, schema)
    assert.match(out, /refusing/, schema)
  }
})

test('refuses to start without MARKETPLACE_DATABASE_URL', async () => {
  const { code, out } = await check(['--schema', 'check_0006'])
  assert.equal(code, 2)
  assert.match(out, /MARKETPLACE_DATABASE_URL is not set/)
})
