// Spec 0005, AC-9 and AC-10 against the REAL server process: the marketplace database stops and comes
// back while Sera and health keep answering at once. Own temp data dir, PGlite for Postgres, no network,
// no real keys. The same drill runs on the server against a really stopped Postgres (slice 2). Run: npm test
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createTestDb } from './testDb.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SENSITIVE = /^(VAPI_|OPENAI_|R2_|RAZORPAY_|RESEND_|MSG91_|WHATSAPP_|SERA_|RETELL_|NETLIFY_|GOOGLE_|VITE_|MARKETPLACE_)/
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !SENSITIVE.test(key)))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let dataDir
let t
const apps = []

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sera-marketplace-'))
  t = await createTestDb({ maxConnections: 12 })
})
after(async () => {
  for (const app of apps) app.proc.kill()
  await t?.close()
  await fs.rm(dataDir, { recursive: true, force: true })
})

async function startApp(extraEnv = {}) {
  const port = 41000 + Math.floor(Math.random() * 8000)
  const proc = spawn(process.execPath, [path.join(here, '..', 'index.js')], {
    env: { ...cleanEnv(), SERA_SKIP_DOTENV: '1', SERA_PORT: String(port), SERA_DATA_DIR: dataDir, ...extraEnv },
    stdio: process.env.SERA_TEST_LOGS ? 'inherit' : 'ignore',
  })
  const app = { port, proc }
  apps.push(app)
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return app
    } catch {
      /* not up yet */
    }
    await sleep(100)
  }
  throw new Error('server did not start')
}

async function health(app) {
  const started = Date.now()
  const body = await (await fetch(`http://127.0.0.1:${app.port}/api/sera/health`)).json()
  return { body, ms: Date.now() - started }
}

async function waitForDb(app, want) {
  for (let i = 0; i < 50; i++) {
    if ((await health(app)).body.db === want) return
    await sleep(100)
  }
  assert.fail(`health never showed db=${want}`)
}

// A Sera route that reads the file store: it must not care about the marketplace database.
async function seraStillAnswers(app) {
  const res = await fetch(`http://127.0.0.1:${app.port}/api/sera/student-code/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'NO-SUCH-CODE' }),
  })
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { valid: false, reason: 'not_found' })
}

test('no MARKETPLACE_DATABASE_URL: health says db off, Sera answers, marketplace paths do not crash', async () => {
  const app = await startApp()
  const { body } = await health(app)
  assert.equal(body.ok, true)
  assert.equal(body.db, 'off')
  await seraStillAnswers(app)
  const res = await fetch(`http://127.0.0.1:${app.port}/api/marketplace/anything`)
  assert.equal(res.status, 404) // no marketplace routes exist until feature 15
})

test('database stops and returns: health answers at once with down then up, Sera never notices', async () => {
  const app = await startApp({ MARKETPLACE_DATABASE_URL: t.url, MARKETPLACE_HEALTH_INTERVAL_MS: '100' })
  await waitForDb(app, 'up')
  await seraStillAnswers(app)

  await t.stopSocket()
  await waitForDb(app, 'down')
  const down = await health(app)
  assert.equal(down.body.ok, true)
  assert.ok(down.ms < 500, `health took ${down.ms} ms while the database was down`)
  await seraStillAnswers(app)

  await t.startSocket()
  await waitForDb(app, 'up') // no restart of the backend
  await seraStillAnswers(app)
  assert.equal(app.proc.exitCode, null, 'the backend kept running throughout')
})
