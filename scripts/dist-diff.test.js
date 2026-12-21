import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changedFiles, parseManifest, sha256, order, walk } from './dist-diff.mjs'

function makeDist() {
  const dir = mkdtempSync(join(tmpdir(), 'dist-diff-'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), '<html>new</html>')
  writeFileSync(join(dir, 'assets', 'app-AAA.js'), 'console.log(1)')
  writeFileSync(join(dir, 'assets', 'app-BBB.css'), 'a{}')
  writeFileSync(join(dir, 'WhatsApp Image 1.jpeg'), 'jpegbytes')
  return dir
}

test('parseManifest reads sha256sum output, with or without ./ and names with spaces', () => {
  const m = parseManifest(`${'a'.repeat(64)}  ./assets/x.js\n${'b'.repeat(64)}  WhatsApp Image 1.jpeg\nnot a line\n`)
  assert.equal(m.get('assets/x.js'), 'a'.repeat(64))
  assert.equal(m.get('WhatsApp Image 1.jpeg'), 'b'.repeat(64))
  assert.equal(m.size, 2)
})

test('nothing is listed when the server already has every file', () => {
  const dir = makeDist()
  try {
    const remote = new Map(walk(dir).map((p) => [p, sha256(join(dir, p))]))
    assert.deepEqual(changedFiles(dir, remote), [])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a changed or missing file is listed, assets first and index.html last', () => {
  const dir = makeDist()
  try {
    const remote = new Map(walk(dir).map((p) => [p, sha256(join(dir, p))]))
    remote.set('index.html', 'f'.repeat(64)) // different content on the server
    remote.delete('assets/app-BBB.css') // missing on the server
    remote.delete('WhatsApp Image 1.jpeg')
    assert.deepEqual(changedFiles(dir, remote), ['assets/app-BBB.css', 'WhatsApp Image 1.jpeg', 'index.html'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('order puts assets, then the rest, then index.html', () => {
  assert.deepEqual(order(['index.html', 'robots.txt', 'assets/b.js', 'assets/a.js']), ['assets/a.js', 'assets/b.js', 'robots.txt', 'index.html'])
})
