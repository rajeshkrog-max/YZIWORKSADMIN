// Offline tests for the locked daily dump (spec 0005, slice 5; AC-5, AC-7, AC-12). The real scripts run under
// bash with fake curl, age, pg_dump, pg_restore, sudo, openssl and pg_isready first on PATH, so nothing reaches
// R2 or Postgres. On Windows this needs Git Bash as `bash`; without a usable bash the tests are skipped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const posix = (p) => p.replace(/\\/g, '/')
const BACKUP = posix(path.join(HERE, 'yzi-backup-postgres'))
const HEALTH = posix(path.join(HERE, 'yzi-health-postgres'))
const R2LIB = posix(path.join(HERE, 'r2.sh'))

const probe = spawnSync('bash', ['-c', 'command -v md5sum sha256sum mktemp >/dev/null && echo ok'], { encoding: 'utf8' })
const skip = probe.stdout?.trim() === 'ok' ? false : 'needs bash with coreutils (Git Bash on Windows)'

const DUMP_BYTES = 'PGDMP fake dump\n'
const AGE_BYTES = `age-encrypted:${DUMP_BYTES}`
const AGE_MD5 = createHash('md5').update(AGE_BYTES).digest('hex')
const KEY_RE = /^dumps\/yzi_marketplace-(\d{8}T\d{2}Z)-deadbeef\.dump\.age$/

const FAKES = {
  // sudo -u postgres <cmd...> runs the command as is.
  sudo: `[ "$1" = -u ] && shift 2; exec "$@"`,
  pg_dump: `[ -z "\${FAKE_PG_DUMP_FAIL:-}" ] || exit 1; printf '${DUMP_BYTES.replace('\n', '\\n')}'`,
  pg_restore: `[ -z "\${FAKE_PG_RESTORE_FAIL:-}" ] || exit 1; cat >/dev/null 2>&1 || true; exit 0`,
  openssl: `echo deadbeef`,
  pg_isready: `[ -z "\${FAKE_PG_DOWN:-}" ] || exit 2; exit 0`,
  // age -R <pub> -o <out> <in>
  age: `[ -z "\${FAKE_AGE_FAIL:-}" ] || exit 1
while [ $# -gt 2 ]; do case "$1" in -o) out=$2; shift 2 ;; *) shift ;; esac; done
{ printf 'age-encrypted:'; cat "$1"; } > "$out"`,
  // Answers from $FAKE/curl.queue, one line per call: "<code> [etag] [content-length]". Logs the method, URL
  // and headers to curl.log, the whole command line to curl.args, and the stdin config to curl.stdin.
  curl: `out=/dev/null; method=GET; url=; hdrs=; printf '%s\\n' "$*" >> "$FAKE/curl.args"
while [ $# -gt 0 ]; do case "$1" in
  -o) out=$2; shift 2 ;; -I) method=HEAD; shift ;; -X) method=$2; shift 2 ;;
  -H) hdrs="$hdrs[$2]"; shift 2 ;; -w|-m|--data-binary|--aws-sigv4|-K) shift 2 ;;
  https://*) url=$1; shift ;; *) shift ;; esac; done
cat >> "$FAKE/curl.stdin"
echo "$method $url $hdrs" >> "$FAKE/curl.log"
line=$(head -1 "$FAKE/curl.queue" 2>/dev/null); sed -i 1d "$FAKE/curl.queue" 2>/dev/null
[ -n "$line" ] || { printf 000; exit 7; }
read -r code etag len <<<"$line"
if [ "$method" = HEAD ]; then
  printf 'HTTP/1.1 %s\\r\\nETag: "%s"\\r\\nContent-Length: %s\\r\\n\\r\\n' "$code" "$etag" "$len" > "$out"
fi
printf '%s' "$code"`,
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yzi-dump-'))
  const bin = path.join(dir, 'bin')
  const fake = path.join(dir, 'fake')
  const set = path.join(dir, 'set')
  for (const d of [bin, fake, set]) fs.mkdirSync(d)
  for (const [name, body] of Object.entries(FAKES)) {
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
  }
  fs.writeFileSync(path.join(dir, 'pub'), 'age1fakepublickey\n')
  fs.writeFileSync(path.join(dir, 'r2-dump.conf'),
    '# test\nendpoint=acct.r2.example\nbucket=yzi-pg-backup\nkey=KEYID123\nsecret=SECRET456\n')
  const p = (...xs) => posix(path.join(dir, ...xs))
  const env = (extra = {}) => {
    const base = { ...process.env }
    const pathKey = Object.keys(base).find((k) => k.toUpperCase() === 'PATH') || 'PATH'
    base[pathKey] = `${bin}${path.delimiter}${base[pathKey]}`
    return {
      ...base,
      FAKE: p('fake'),
      YZI_PG_DUMP_CONF: p('r2-dump.conf'),
      YZI_PG_DUMP_PUBKEY: p('pub'),
      YZI_PG_DUMP_STATUS: p('status', 'pg-dump.status'),
      YZI_R2_LIB: R2LIB,
      YZI_PG_DUMP_RETRY_SLEEP: '0',
      YZI_HEALTH_CACHE: p('cache'),
      ...extra,
    }
  }
  const queue = (...lines) => fs.writeFileSync(path.join(fake, 'curl.queue'), lines.map((l) => `${l}\n`).join(''))
  const read = (...xs) => { try { return fs.readFileSync(path.join(dir, ...xs), 'utf8') } catch { return '' } }
  const status = () => read('status', 'pg-dump.status')
  const writeStatus = (text) => {
    fs.mkdirSync(path.join(dir, 'status'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'status', 'pg-dump.status'), text)
  }
  const curlCalls = () => read('fake', 'curl.log').split('\n').filter(Boolean)
  const backup = (extra) => spawnSync('bash', [BACKUP, p('set')], { env: env(extra), encoding: 'utf8' })
  const health = (extra) => spawnSync('bash', [HEALTH], { env: env(extra), encoding: 'utf8' })
  const warnings = (r) => r.stdout.split('\n').filter(Boolean).map((l) => l.split('|')[0])
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true })
  return { dir, p, queue, read, status, writeStatus, curlCalls, backup, health, warnings, cleanup }
}

const okLine = (s) => s.split('\n').find((l) => l.startsWith('ok ')) || ''
const failLine = (s) => s.split('\n').find((l) => l.startsWith('fail ')) || ''
const utcHour = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 11) + 'Z'

test('nightly dump: a 200 writes ok <epoch> <key> <bytes>, the key from the UTC date and hour', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.queue('200')
  const before = new Date()
  const r = s.backup()
  const after = new Date()
  assert.equal(r.status, 0, r.stderr)
  const [, epoch, key, bytes] = okLine(s.status()).split(' ')
  const m = KEY_RE.exec(key)
  assert.ok(m, `key ${key}`)
  assert.ok([utcHour(before), utcHour(after)].includes(m[1]), `hour ${m[1]}`)
  assert.equal(Number(bytes), Buffer.byteLength(AGE_BYTES))
  assert.ok(Math.abs(Number(epoch) - Date.now() / 1000) < 60)
  assert.equal(failLine(s.status()), '')
  // The plain dump stays in the set (AC-7); the encrypted copy is gone.
  assert.equal(s.read('set', 'yzi_marketplace.dump'), DUMP_BYTES)
  assert.equal(fs.existsSync(path.join(s.dir, 'set', 'yzi_marketplace.dump.age')), false)
  // One create only put to the bucket from the config, with the body hash R2 checks.
  const calls = s.curlCalls()
  assert.equal(calls.length, 1)
  assert.match(calls[0], new RegExp(`^PUT https://acct\\.r2\\.example/yzi-pg-backup/${key.replace(/\./g, '\\.')} `))
  assert.match(calls[0], /\[If-None-Match: \*\]/)
  assert.match(calls[0], /\[x-amz-content-sha256: [0-9a-f]{64}\]/)
  // The key pair goes on stdin, never on curl's command line.
  assert.doesNotMatch(s.read('fake', 'curl.args'), /KEYID123|SECRET456/)
  assert.match(s.read('fake', 'curl.stdin'), /user = "KEYID123:SECRET456"/)
})

// "Key exists": R2 answers 409 ObjectLockedByBucketPolicy under the dumps/ lock (seen on R2, 2026-11-28) and
// 412 without a lock. Both mean the same and are handled the same.
for (const exists of ['409', '412']) {
  test(`nightly dump: a ${exists} on the first put fails the run and never writes ok`, { skip }, (t) => {
    const s = setup(); t.after(s.cleanup)
    s.queue(exists)
    const r = s.backup()
    assert.equal(r.status, 1)
    assert.equal(okLine(s.status()), '')
    assert.match(failLine(s.status()), new RegExp(`^fail \\d+ upload refused: HTTP ${exists}, dumps/.* already exists$`))
    assert.equal(s.curlCalls().length, 1, `no HEAD after a first try ${exists}`)
  })

  test(`nightly dump: a ${exists} after a retry is accepted only when the ETag is our own md5`, { skip }, (t) => {
    const s = setup(); t.after(s.cleanup)
    s.queue('503', exists, `200 ${AGE_MD5} ${Buffer.byteLength(AGE_BYTES)}`)
    const r = s.backup()
    assert.equal(r.status, 0, r.stderr)
    assert.match(okLine(s.status()), /^ok \d+ dumps\//)
    const calls = s.curlCalls()
    assert.deepEqual(calls.map((c) => c.split(' ')[0]), ['PUT', 'PUT', 'HEAD'])
    assert.equal(calls[0].split(' ')[1], calls[1].split(' ')[1], 'the retry uses the same key')
  })

  test(`nightly dump: a ${exists} after a retry with a different ETag fails`, { skip }, (t) => {
    const s = setup(); t.after(s.cleanup)
    s.queue('000', exists, `200 0123456789abcdef0123456789abcdef 99`)
    const r = s.backup()
    assert.equal(r.status, 1)
    assert.equal(okLine(s.status()), '')
    assert.match(failLine(s.status()), new RegExp(`HTTP ${exists}`))
  })
}

test('nightly dump: 5xx and no answer are retried 3 times, then the run fails', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.queue('500', '502', '000', '503', '200')
  const r = s.backup()
  assert.equal(r.status, 1)
  assert.equal(s.curlCalls().length, 4)
  assert.match(failLine(s.status()), /upload failed: HTTP 503 after 4 tries/)
})

test('nightly dump: any other answer (403) fails at once', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.queue('403', '200')
  assert.equal(s.backup().status, 1)
  assert.equal(s.curlCalls().length, 1)
  assert.match(failLine(s.status()), /HTTP 403/)
})

test('nightly dump: a failure inside pg_dump, the test read or age leaves a fail line', { skip }, (t) => {
  for (const [flag, stage] of [['FAKE_PG_DUMP_FAIL', 'dump'], ['FAKE_PG_RESTORE_FAIL', 'test-read'], ['FAKE_AGE_FAIL', 'encrypt']]) {
    const s = setup(); t.after(s.cleanup)
    s.queue('200')
    const r = s.backup({ [flag]: '1' })
    assert.equal(r.status, 1, flag)
    assert.match(failLine(s.status()), new RegExp(`^fail \\d+ ${stage} failed \\(line \\d+\\)$`), flag)
    assert.equal(s.curlCalls().length, 0, `${flag}: nothing uploaded`)
  }
})

test('nightly dump: a missing public key or config value fails, the plain dump is still made', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  const r = s.backup({ YZI_PG_DUMP_PUBKEY: s.p('nope.pub') })
  assert.equal(r.status, 1)
  assert.match(failLine(s.status()), /missing public key/)
  assert.equal(s.read('set', 'yzi_marketplace.dump'), DUMP_BYTES)

  fs.writeFileSync(path.join(s.dir, 'r2-dump.conf'), 'endpoint=acct.r2.example\nbucket=yzi-pg-backup\nkey=K\n')
  assert.equal(s.backup().status, 1)
  assert.match(failLine(s.status()), /no secret= in /)
  assert.equal(s.curlCalls().length, 0)
})

test('nightly dump: the ok and fail lines are replaced independently', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus('ok 1000 dumps/old 5\nfail 900 old reason\n')
  s.queue('403')
  s.backup()
  assert.equal(okLine(s.status()), 'ok 1000 dumps/old 5', 'a failure keeps the last ok line')
  assert.match(failLine(s.status()), /HTTP 403/)
  const failed = failLine(s.status())
  s.queue('200')
  assert.equal(s.backup().status, 0)
  assert.equal(failLine(s.status()), failed, 'a success keeps the last fail line')
  assert.match(okLine(s.status()), /^ok \d+ dumps\/yzi_marketplace-\d{8}T\d{2}Z-deadbeef\.dump\.age \d+$/)
  assert.equal(s.status().split('\n').filter(Boolean).length, 2)
})

// Health (AC-12)
const now = () => Math.floor(Date.now() / 1000)
const KEY = 'dumps/yzi_marketplace-20261129T21Z-1a2b3c4d.dump.age'

test('health: a fresh ok whose key is in R2 with the recorded size warns nothing, and is cached', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`ok ${now() - 3600} ${KEY} 1234\n`)
  s.queue('200 etag 1234')
  const r = s.health()
  assert.deepEqual(s.warnings(r), [], r.stdout)
  assert.match(s.curlCalls()[0], new RegExp(`^HEAD https://acct\\.r2\\.example/yzi-pg-backup/${KEY.replace(/\./g, '\\.')} `))
  // Within 6 hours the good answer is reused: no second HEAD.
  assert.deepEqual(s.warnings(s.health()), [])
  assert.equal(s.curlCalls().length, 1)
  // After 6 hours it asks R2 again.
  s.queue('200 etag 1234')
  s.health({ YZI_PG_DUMP_HEAD_EVERY_SEC: '0' })
  assert.equal(s.curlCalls().length, 2)
})

test('health: a missing status file warns', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  assert.deepEqual(s.warnings(s.health()), ['pg-dump-none'])
  assert.equal(s.curlCalls().length, 0)
})

test('health: a fail line newer than the ok line warns', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`ok ${now() - 7200} ${KEY} 1234\nfail ${now() - 60} upload refused: HTTP 403\n`)
  s.queue('200 etag 1234')
  const r = s.health()
  assert.deepEqual(s.warnings(r), ['pg-dump-fail'])
  assert.match(r.stdout, /HTTP 403/)
})

test('health: an older fail line does not warn', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`fail ${now() - 90000} old\nok ${now() - 3600} ${KEY} 1234\n`)
  s.queue('200 etag 1234')
  assert.deepEqual(s.warnings(s.health()), [])
})

test('health: an ok line 27 hours old warns stale', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`ok ${now() - 27 * 3600} ${KEY} 1234\n`)
  s.queue('200 etag 1234')
  assert.deepEqual(s.warnings(s.health()), ['pg-dump-stale'])
})

test('health: a key not in R2, or a size that differs, warns and is checked again next run', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`ok ${now() - 3600} ${KEY} 1234\n`)
  s.queue('404', '200 etag 999')
  assert.deepEqual(s.warnings(s.health()), ['pg-dump-missing'])
  const r = s.health()
  assert.deepEqual(s.warnings(r), ['pg-dump-missing'])
  assert.match(r.stdout, /999 bytes, expected 1234/)
  assert.equal(s.curlCalls().length, 2, 'a failure is never cached')
})

test('health: Postgres down warns, and the dump checks still run', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`ok ${now() - 3600} ${KEY} 1234\n`)
  s.queue('200 etag 1234')
  assert.deepEqual(s.warnings(s.health({ FAKE_PG_DOWN: '1' })), ['pg-down'])
  assert.equal(s.curlCalls().length, 1)
})

test('health: an unreadable config warns that R2 cannot be checked', { skip }, (t) => {
  const s = setup(); t.after(s.cleanup)
  s.writeStatus(`ok ${now() - 3600} ${KEY} 1234\n`)
  const r = s.health({ YZI_PG_DUMP_CONF: s.p('missing.conf') })
  assert.deepEqual(s.warnings(r), ['pg-dump-check'])
  assert.equal(s.curlCalls().length, 0)
})
