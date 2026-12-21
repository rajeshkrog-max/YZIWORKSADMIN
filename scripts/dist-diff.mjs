#!/usr/bin/env node
// Helper for scripts/deploy-frontend.sh: works out which files of dist/ the server does not have yet.
//
//   node scripts/dist-diff.mjs changed <distDir> <remoteManifest>
//       Prints, one per line, every file of <distDir> whose sha256 is missing from or different in
//       <remoteManifest> (the output of `sha256sum` run in the web root). Order: hashed assets first,
//       index.html last, so a visitor never gets an index.html that points at a file not uploaded yet.
//   node scripts/dist-diff.mjs manifest <distDir>
//       Prints `sha256  path` for every file (the same format as sha256sum).
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export function walk(dir, root = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, root, out)
    else out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

export const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

// sha256sum lines: "<64 hex>  <path>" (path may start with "./"). A leading backslash marks an escaped name.
export function parseManifest(text) {
  const map = new Map()
  for (const line of text.split(/\r?\n/)) {
    const m = /^\\?([0-9a-f]{64}) [ *](.+)$/.exec(line)
    if (m) map.set(m[2].replace(/^\.\//, ''), m[1])
  }
  return map
}

export function order(paths) {
  const rank = (p) => (p === 'index.html' ? 2 : p.startsWith('assets/') ? 0 : 1)
  return [...paths].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

export function changedFiles(distDir, remote) {
  return order(walk(distDir).filter((p) => remote.get(p) !== sha256(join(distDir, p))))
}

if (process.argv[1]?.endsWith('dist-diff.mjs')) {
  const [mode, distDir, manifestPath] = process.argv.slice(2)
  if (mode === 'changed' && distDir && manifestPath) {
    const remote = parseManifest(readFileSync(manifestPath, 'utf8'))
    for (const p of changedFiles(distDir, remote)) console.log(p)
  } else if (mode === 'manifest' && distDir) {
    for (const p of walk(distDir).sort()) console.log(`${sha256(join(distDir, p))}  ${p}`)
  } else {
    console.error('usage: dist-diff.mjs changed <distDir> <remoteManifest> | manifest <distDir>')
    process.exit(2)
  }
}
