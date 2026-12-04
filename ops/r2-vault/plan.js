// Backup vault planner (spec 0005, slice 4 tasks 12 and 16; AC-5). Pure: no I/O, no clock. worker.js lists
// both buckets, calls planVault() once per run and carries out the copies in the order returned.
//
// Facts confirmed against the real bucket on 2026-11-27 (repo-ls of yzi-pg-backup, and a listing taken while a
// differential ran):
//   - WAL:      pgbackrest/archive/yzi/18-1/0000000100000000/<24 hex>-<40 hex>.zst
//   - .backup:  pgbackrest/archive/yzi/18-1/0000000100000000/<24 hex>.<8 hex>.backup (not compressed)
//   - folders:  pgbackrest/backup/yzi/20261127-160438F/ and 20261127-160438F_20261127-163511D/
//   - during a backup the folder holds pg_data/... and backup.manifest.copy only; backup.manifest appears last,
//     in the same second as the final backup.manifest.copy or after it. So backup.manifest marks a finished
//     folder, and it is the file the vault copies last.
//   - pgBackRest also keeps backup/yzi/backup.history/<year>/<label>.manifest.gz (not needed for a restore).
//
// The server's token can still create new keys in yzi-pg-backup (its lock only blocks overwrite and delete),
// so a key's shape is not enough. Keys that could steer the copy order are rejected too (spec 0005, Value
// sourcing, "Keys that could steer the copy order"): an archive id outside ARCHIVE_IDS, a WAL folder more than
// one step above the vault's newest, a timeline above 1 without its .history file, and a backup label dated
// more than an hour after the run started.

export const ARCHIVE_PREFIX = 'pgbackrest/archive/yzi/'
export const BACKUP_PREFIX = 'pgbackrest/backup/yzi/'
export const HISTORY_PREFIX = 'history/'
export const STATUS_KEY = 'vault-status.json'
export const LAST_FILE = 'backup.manifest'
export const INFO_KEYS = [
  `${ARCHIVE_PREFIX}archive.info`,
  `${ARCHIVE_PREFIX}archive.info.copy`,
  `${BACKUP_PREFIX}backup.info`,
  `${BACKUP_PREFIX}backup.info.copy`,
]
// Exact keys that are known and harmless, never copied and not counted as rejected. The lock test probe from
// 2026-11-27 stays locked until about 2026-12-11; delete it then and remove it here.
export const IGNORED_KEYS = new Set([`${ARCHIVE_PREFIX}18-lock-probe.txt`])
// pgBackRest's own folder of old manifests: not needed for a restore, never listed or copied.
export const IGNORED_PREFIXES = [`${BACKUP_PREFIX}backup.history/`]
export const DEFAULT_LIMITS = { maxObjects: 2000, maxBytes: 2 * 1024 ** 3 }
export const COPY_CALLS = 2 // get and a create only put
export const FUTURE_LABEL_SLACK_MS = 60 * 60 * 1000

export const LABEL_RE = /^\d{8}-\d{6}F(_\d{8}-\d{6}[DI])?$/
const ARCHIVE_ID_RE = /^\d+-\d+$/
// Relative to "<archive id>/". Group 1 is the WAL folder (16 hex) or the timeline (8 hex), group 2 the segment.
const WAL_REL_RE = /^([0-9A-F]{16})\/([0-9A-F]{24})(-[0-9a-f]{40})?(\.zst)?$/
const BACKUP_FILE_REL_RE = /^([0-9A-F]{16})\/([0-9A-F]{24})\.[0-9A-F]{8}\.backup(\.zst)?$/
const HISTORY_REL_RE = /^([0-9A-F]{8})\.history(\.zst)?$/
const FOLDER_PATH_RE = /^[A-Za-z0-9_.\-/]+$/

/** "a,b , c" → ['a','b','c']; empty or unset → []. */
export function parseList(value) {
  return String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean)
}

/**
 * Splits a key under pgbackrest/archive/yzi/. Returns null for a key outside that prefix, { root: true } for a
 * key directly under it, else { id, kind, folder, tl } where kind is 'wal' (a segment or a .backup file),
 * 'history', or null (no known shape). tl is the timeline as a number (the segment's first 8 hex).
 */
export function parseArchiveKey(key) {
  if (!key.startsWith(ARCHIVE_PREFIX)) return null
  const rest = key.slice(ARCHIVE_PREFIX.length)
  const slash = rest.indexOf('/')
  if (slash < 0) return { root: true }
  const id = rest.slice(0, slash)
  const rel = rest.slice(slash + 1)
  if (!ARCHIVE_ID_RE.test(id)) return { id, kind: null }
  const m = WAL_REL_RE.exec(rel) ?? BACKUP_FILE_REL_RE.exec(rel)
  if (m) return { id, kind: 'wal', folder: m[1], tl: parseInt(m[2].slice(0, 8), 16) }
  const h = HISTORY_REL_RE.exec(rel)
  if (h) return { id, kind: 'history', tl: parseInt(h[1], 16) }
  return { id, kind: null }
}

/** Shape only: 'info', 'ignored', 'wal' (a segment, .backup or .history file of an allowed id) or 'rejected'. */
export function classifyArchiveKey(key, archiveIds) {
  if (INFO_KEYS.includes(key)) return 'info'
  if (IGNORED_KEYS.has(key)) return 'ignored'
  const p = parseArchiveKey(key)
  return p && !p.root && p.kind && archiveIds.includes(p.id) ? 'wal' : 'rejected'
}

/**
 * Sorts the top of pgbackrest/archive/yzi/ (a listing with delimiter "/"): archive id folders must be in
 * archiveIds; objects directly under it must be the two info files or a known ignored key.
 */
export function classifyArchiveRoot(prefixes, objects, archiveIds) {
  const rejected = []
  const ignored = []
  const info = []
  for (const p of prefixes) {
    const id = p.startsWith(ARCHIVE_PREFIX) && p.endsWith('/') ? p.slice(ARCHIVE_PREFIX.length, -1) : ''
    if (!archiveIds.includes(id)) rejected.push(p)
  }
  for (const o of objects) {
    if (INFO_KEYS.includes(o.key)) info.push(o)
    else if (IGNORED_KEYS.has(o.key)) ignored.push(o.key)
    else rejected.push(o.key)
  }
  return { rejected, ignored, info }
}

/** The start time of a backup label (its first YYYYMMDD-HHMMSS, UTC) in ms since epoch. */
export function labelStartMs(label) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(label)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN
}

/** True when key is a file inside the backup folder `label` with a sane relative path. */
export function isFolderKey(key, label) {
  const base = `${BACKUP_PREFIX}${label}/`
  if (!LABEL_RE.test(label) || !key.startsWith(base)) return false
  const rest = key.slice(base.length)
  return rest.length > 0 && FOLDER_PATH_RE.test(rest) && !rest.split('/').some((p) => p === '' || p === '.' || p === '..')
}

/**
 * Sorts the top of pgbackrest/backup/yzi/ (a listing with delimiter "/") into backup labels, skipped labels,
 * ignored and rejected entries. A label dated more than an hour after `now` is rejected (it could otherwise
 * become the newest complete folder and hide every older one). A label in skipLabels is set aside by hand:
 * never copied, never blocking, never the newest complete folder.
 * @param {string[]} prefixes delimited prefixes, e.g. "pgbackrest/backup/yzi/20261127-160438F/"
 * @param {{key:string}[]} objects objects directly under the prefix
 * @param {{now?:number, skipLabels?:string[]}} [opts]
 */
export function classifyBackupRoot(prefixes, objects, { now, skipLabels = [] } = {}) {
  const labels = []
  const skipped = []
  const rejected = []
  const ignored = []
  for (const p of prefixes) {
    if (IGNORED_PREFIXES.includes(p)) continue
    const label = p.startsWith(BACKUP_PREFIX) && p.endsWith('/') ? p.slice(BACKUP_PREFIX.length, -1) : ''
    if (!LABEL_RE.test(label)) rejected.push(p)
    else if (skipLabels.includes(label)) skipped.push(label)
    else if (now != null && !(labelStartMs(label) <= now + FUTURE_LABEL_SLACK_MS)) rejected.push(p)
    else labels.push(label)
  }
  for (const o of objects) {
    if (INFO_KEYS.includes(o.key)) continue
    if (IGNORED_KEYS.has(o.key)) ignored.push(o.key)
    else rejected.push(o.key)
  }
  return { labels: labels.sort(), skipped: skipped.sort(), rejected, ignored }
}

/** The vault's history folder for a moment: history/<UTC YYYYMMDD>/ */
export function historyDay(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10).replaceAll('-', '')
}

const iso = (d) => (d instanceof Date ? d.toISOString() : String(d))

/**
 * Plans one vault run. Never plans a delete. Never overwrites a key, except the four root info files.
 *
 * @param {object} input
 * @param {number} input.now  ms since epoch (the run's start)
 * @param {string[]} input.archiveIds  pgBackRest archive ids the vault accepts (ARCHIVE_IDS, e.g. ['18-1'])
 * @param {string[]} [input.skipLabels]  backup labels set aside by hand (SKIP_LABELS)
 * @param {{prefixes:string[], objects:{key:string,size:number,uploaded:Date|string}[]}} [input.srcArchiveRoot]
 *   source listing of pgbackrest/archive/yzi/ with delimiter "/" (archive ids and the archive.info files)
 * @param {{key:string,size:number,uploaded:Date|string}[]} input.srcArchive  one page of the source listing
 *   under pgbackrest/archive/yzi/ (recursive) from the WAL window on, in key order
 * @param {{id:string, newest:string}|null} [input.walWindow]  the vault's newest archive id and its newest WAL
 *   folder (16 hex); null when the vault holds no WAL yet (then the one step rule is off)
 * @param {string[]} input.srcBackupPrefixes  delimited prefixes of pgbackrest/backup/yzi/
 * @param {{key:string,size:number,uploaded:Date|string}[]} input.srcBackupObjects  objects directly under it
 * @param {{label:string, src:{key:string,size:number}[]}[]} input.folders  full source listing of each
 *   backup folder that is not yet complete in the vault (the worker skips folders whose backup.manifest is
 *   already in the vault)
 * @param {Map<string,{size:number,srcUploaded?:string}>} input.dst  every vault key the worker listed or
 *   headed: the archive root, the WAL window, the listed folders, the root info keys and today's history folder
 * @param {{maxObjects?:number,maxBytes?:number,maxCalls?:number}} [input.limits]  maxCalls is the R2 calls left
 *   for copying; the info and history copies are reserved from it first, at COPY_CALLS each
 */
export function planVault(input) {
  const {
    now, archiveIds, skipLabels = [], srcArchiveRoot = { prefixes: [], objects: [] }, srcArchive = [],
    walWindow = null, srcBackupPrefixes = [], srcBackupObjects = [], folders = [], dst,
  } = input
  if (!Array.isArray(archiveIds) || archiveIds.length === 0) throw new Error('archiveIds (ARCHIVE_IDS) is empty')
  const limits = { ...DEFAULT_LIMITS, ...input.limits }
  const rejected = new Set()
  const ignored = new Set()
  const mismatch = []
  const heldBack = []
  const info = new Map()

  // 0. The archive root: unknown archive ids and stray root objects. Keys under an unknown id are reported
  //    once, as their folder, and never looked at again.
  const top = classifyArchiveRoot(srcArchiveRoot.prefixes, srcArchiveRoot.objects, archiveIds)
  for (const k of top.rejected) rejected.add(k)
  for (const k of top.ignored) ignored.add(k)
  for (const o of top.info) info.set(o.key, o)

  // Timelines with a .history file, in the source page or the vault: "<id>/<tl>".
  const knownTimelines = new Set()
  const noteHistory = (key) => {
    const p = parseArchiveKey(key)
    if (p?.kind === 'history') knownTimelines.add(`${p.id}/${p.tl}`)
  }
  for (const o of srcArchive) noteHistory(o.key)
  for (const key of dst.keys()) if (key.startsWith(ARCHIVE_PREFIX)) noteHistory(key)
  const windowLog = walWindow ? parseInt(walWindow.newest.slice(8), 16) : null

  // 1. WAL: every allowed key the vault lacks, in key order (the order pgBackRest wrote them).
  const walNeeded = []
  for (const o of srcArchive) {
    const p = parseArchiveKey(o.key)
    if (!p) continue // outside the archive prefix: never listed
    if (p.root) {
      if (INFO_KEYS.includes(o.key)) info.set(o.key, o)
      else if (IGNORED_KEYS.has(o.key)) ignored.add(o.key)
      else rejected.add(o.key)
      continue
    }
    if (!archiveIds.includes(p.id)) { rejected.add(`${ARCHIVE_PREFIX}${p.id}/`); continue }
    // The vault listing first: a key already there needs no pattern check (keeps a run's CPU low).
    const have = dst.get(o.key)
    if (have) {
      if (have.size !== o.size) mismatch.push({ key: o.key, srcSize: o.size, dstSize: have.size })
      continue
    }
    if (!p.kind) { rejected.add(o.key); continue }
    if (p.kind === 'wal') {
      if (p.tl > 1 && !knownTimelines.has(`${p.id}/${p.tl}`)) { rejected.add(o.key); continue } // no <tl>.history
      if (walWindow && p.id === walWindow.id && parseInt(p.folder.slice(8), 16) > windowLog + 1) { rejected.add(o.key); continue }
    }
    walNeeded.push({ kind: 'wal', from: o.key, to: o.key, size: o.size, uploaded: o.uploaded })
  }

  // 2. Backup folders: finished ones only (backup.manifest present), oldest label first, manifest last.
  const root = classifyBackupRoot(srcBackupPrefixes, srcBackupObjects, { now, skipLabels })
  for (const k of root.rejected) rejected.add(k)
  for (const k of root.ignored) ignored.add(k)
  for (const o of srcBackupObjects) if (INFO_KEYS.includes(o.key)) info.set(o.key, o)
  const allowed = new Set(root.labels)

  const backupNeeded = []
  const byLabel = [...folders].sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
  for (const { label, src } of byLabel) {
    if (!allowed.has(label)) continue // skipped by hand, or rejected above
    const manifestKey = `${BACKUP_PREFIX}${label}/${LAST_FILE}`
    const manifest = src.find((o) => o.key === manifestKey)
    if (!manifest) { heldBack.push(label); continue } // still running, or aborted: never a time based fallback
    const copies = []
    let folderBad = false
    for (const o of [...src].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
      if (o.key === manifestKey) continue
      const have = dst.get(o.key)
      if (have) {
        if (have.size !== o.size) { mismatch.push({ key: o.key, srcSize: o.size, dstSize: have.size }); folderBad = true }
        continue
      }
      if (!isFolderKey(o.key, label)) { rejected.add(o.key); folderBad = true; continue }
      copies.push({ kind: 'backup', label, from: o.key, to: o.key, size: o.size })
    }
    const haveManifest = dst.get(manifestKey)
    if (haveManifest && haveManifest.size !== manifest.size) {
      mismatch.push({ key: manifestKey, srcSize: manifest.size, dstSize: haveManifest.size })
    } else if (!haveManifest && !folderBad) {
      // Last, so its presence in the vault means the whole folder is there. Held back while anything in the
      // folder is wrong, so a broken folder never looks complete.
      copies.push({ kind: 'backup', label, from: manifestKey, to: manifestKey, size: manifest.size, last: true })
    }
    backupNeeded.push(...copies)
  }

  // 3. Info files, after the folders: the root copies when changed (the only keys ever replaced), and once a
  //    UTC day into history/<day>/ (create only, locked prefix). A restore only ever uses a history/ copy.
  //    Planned before the caps, because their calls are reserved from the budget first.
  const infoCopies = []
  const historyCopies = []
  const day = historyDay(now)
  for (const key of INFO_KEYS) {
    const o = info.get(key)
    if (!o) continue
    const have = dst.get(key)
    if (!have || have.size !== o.size || have.srcUploaded !== iso(o.uploaded)) {
      infoCopies.push({ kind: 'info', from: key, to: key, size: o.size, replace: true })
    }
    const hkey = `${HISTORY_PREFIX}${day}/${key}`
    if (!dst.has(hkey)) historyCopies.push({ kind: 'history', from: key, to: hkey, size: o.size })
  }

  // 4. Caps: WAL first, with at least half of each cap; backups get the rest. Stopping is always in order,
  //    so the vault's WAL stays a contiguous run of keys and a folder's manifest never goes ahead of its files.
  //    The first object of each phase always fits the byte cap, so one large file can never stall the vault.
  let maxObjects = limits.maxObjects
  if (limits.maxCalls != null) {
    const callsForObjects = limits.maxCalls - (infoCopies.length + historyCopies.length) * COPY_CALLS
    maxObjects = Math.max(0, Math.min(maxObjects, Math.floor(callsForObjects / COPY_CALLS)))
  }
  const sum = (xs) => xs.reduce((n, x) => n + x.size, 0)
  const walMaxObjects = Math.max(Math.ceil(maxObjects / 2), maxObjects - backupNeeded.length)
  const walMaxBytes = Math.max(Math.ceil(limits.maxBytes / 2), limits.maxBytes - sum(backupNeeded))
  const walTaken = take(walNeeded, walMaxObjects, walMaxBytes)
  const backupTaken = take(backupNeeded, maxObjects - walTaken.length, limits.maxBytes - sum(walTaken))
  const capped = walTaken.length < walNeeded.length || backupTaken.length < backupNeeded.length

  const left = walNeeded.slice(walTaken.length)
  return {
    copies: [...walTaken, ...backupTaken, ...infoCopies, ...historyCopies],
    rejected: [...rejected],
    ignored: [...ignored],
    skipped: root.skipped,
    mismatch,
    heldBack,
    capped,
    backlogWal: left.length,
    oldestUncopiedAge: left.length ? Math.max(0, Math.floor((now - new Date(left[0].uploaded).getTime()) / 1000)) : 0,
  }
}

/**
 * AC-12's backup lag: seconds since the backup.manifest upload of the oldest finished folder that is still not
 * complete in the vault; 0 when none. `folders` are the folders the run listed (oldest first), `completed` the
 * labels whose manifest reached the vault this run, `unlisted` the incomplete labels the run did not list (a
 * folder not listed has no manifest time at hand, so its label's start time stands in: older, so the age errs
 * high, never low).
 */
export function unvaultedBackupAge({ now, folders = [], completed = new Set(), unlisted = [] }) {
  const age = (ms) => Math.max(0, Math.floor((now - ms) / 1000))
  for (const f of folders) {
    if (completed.has(f.label)) continue
    const m = f.src.find((o) => o.key === `${BACKUP_PREFIX}${f.label}/${LAST_FILE}`)
    if (m) return age(new Date(m.uploaded).getTime())
  }
  for (const label of unlisted) {
    const ms = labelStartMs(label)
    if (Number.isFinite(ms)) return age(ms)
  }
  return 0
}

function take(items, maxObjects, maxBytes) {
  const out = []
  let bytes = 0
  for (const it of items) {
    if (out.length >= maxObjects) break
    if (out.length > 0 && bytes + it.size > maxBytes) break
    out.push(it)
    bytes += it.size
  }
  return out
}
