// Cloudflare Worker yzi-pg-vault (spec 0005, slice 4 tasks 12 and 16; AC-5, AC-12). On a short cron it copies
// pgBackRest's WAL and finished base backups from R2 bucket yzi-pg-backup (binding SRC) into yzi-pg-vault
// (binding DST), a bucket the server holds no token for. It only adds objects there: never a delete, never an
// overwrite (the four root info files and vault-status.json excepted). It keeps no state between runs: each run
// lists, plans (plan.js, once) and copies from scratch, so it is safe to run again, to overlap, or to resume
// after an outage. It ends every run by writing vault-status.json to both buckets: the copy in SRC is the one
// yzi-health reads on the server, the copy in DST is the one a restore trusts (the server cannot forge it).
//
// Built for Workers Free (the owner's choice, 27 Nov): each run stays within MAX_OPS R2 calls (default 45,
// under the 50 subrequests a Free run may make), counting every listing call and both status writes, and does
// little CPU work (Free allows 10 ms a run). A steady run spends about 13 calls listing plus the 2 status
// writes, and copies with the rest, two calls per object; the cron makes up the pace. No fetch handler on
// purpose: the Worker has no public address.

import {
  planVault, classifyBackupRoot, historyDay, parseList, unvaultedBackupAge,
  ARCHIVE_PREFIX, BACKUP_PREFIX, HISTORY_PREFIX, STATUS_KEY, LAST_FILE, COPY_CALLS,
} from './plan.js'

const MAX_LIST_PAGES = 40 // the budget always binds first on Free; this bounds a listing on Workers Paid
const DEADLINE_MS = 12 * 60 * 1000 // cron runs may last 15 minutes; stop starting copies after 12
const CONCURRENCY = 3 // a Worker may hold 6 connections open; a copy holds two (get and put)
const LIST_MAX = 50 // entries kept per list in the status file
const FOLDERS_PER_RUN = 2 // folders complete strictly in order, so listing more is wasted work
const STATUS_WRITES = 2 // vault-status.json into SRC and into DST, always reserved

export default {
  async scheduled(_controller, env) {
    const s = await runVault(env)
    console.log(JSON.stringify({
      ok: s.ok, copied: s.copied, bytes: s.bytes, capped: s.capped, backlogWal: s.backlogWal,
      oldestUnvaultedBackupAge: s.oldestUnvaultedBackupAge, rejected: s.rejectedCount, mismatch: s.mismatchCount,
      failed: s.failedCount, skipped: s.skipped.length, ops: s.ops, error: s.error,
    }))
  },
}

/**
 * One vault run. Exported for tests, which pass fake buckets, a clock and a FixedLengthStream stand in.
 * @returns {Promise<object>} the status written to vault-status.json
 */
export async function runVault(env, { clock = Date.now, FixedLengthStream = globalThis.FixedLengthStream } = {}) {
  const started = clock()
  const ctx = { ops: 0, maxOps: num(env.MAX_OPS, 45), reserve: STATUS_WRITES, deadline: started + DEADLINE_MS }
  const status = {
    lastRunAt: new Date(started).toISOString(), lastSuccessAt: null, ok: false,
    copied: 0, bytes: 0, capped: false, backlogWal: 0, oldestUncopiedAge: 0, oldestUnvaultedBackupAge: 0,
    rejected: [], rejectedCount: 0, mismatch: [], mismatchCount: 0, failed: [], failedCount: 0,
    ignored: [], heldBack: [], skipped: [], vanished: 0, ops: 0, durationMs: 0, error: null,
  }
  const note = (list, value) => { status[`${list}Count`]++; if (status[list].length < LIST_MAX) status[list].push(value) }

  try {
    // The previous run's own copy in the vault: the server can forge the copy in SRC, not this one.
    status.lastSuccessAt = (await readJson(env.DST, STATUS_KEY, ctx))?.lastSuccessAt ?? null
    const archiveIds = parseList(env.ARCHIVE_IDS)
    if (!archiveIds.length) throw new Error('ARCHIVE_IDS is not set in wrangler.toml')
    const skipLabels = parseList(env.SKIP_LABELS)

    // --- list -------------------------------------------------------------------------------------------
    const dst = new Map()
    const addDst = (objects) => { for (const o of objects) dst.set(o.key, { size: o.size, srcUploaded: o.srcUploaded }) }

    // Archive roots, with delimiter: the source's archive ids and archive.info files; the vault's ids and its
    // root archive.info copies (with the source upload time they came from).
    const srcArchiveRoot = await listAll(env.SRC, { prefix: ARCHIVE_PREFIX, delimiter: '/' }, ctx)
    const vaultArchive = await listAll(env.DST, { prefix: ARCHIVE_PREFIX, delimiter: '/', include: ['customMetadata'] }, ctx)
    addDst(vaultArchive.objects)
    // WAL: start at the vault's two newest WAL folders (re listed on both sides), so a key that reached the
    // source a little out of order, or a copy that failed, is still found next run. One page of source WAL a
    // run, never more: a run copies only about 15 objects, and a longer backlog drains page by page.
    const win = await walWindow(env.DST, vaultArchive.prefixes, archiveIds, ctx)
    addDst(win.dstObjects)
    const archive = await listAll(env.SRC, { prefix: ARCHIVE_PREFIX, ...(win.startAfter ? { startAfter: win.startAfter } : {}) }, ctx, 1)
    const srcArchive = win.startAfter ? archive.objects.filter((o) => o.key > win.startAfter) : archive.objects
    if (archive.truncated) status.capped = true

    // Backups. Folders reach the vault strictly oldest first, so once the newest complete one is found, every
    // older one is complete too: check from the newest down and stop there (usually one head a run). Skipped
    // and rejected labels are not in `labels`, so they can never count as the newest complete folder.
    const root = await listAll(env.SRC, { prefix: BACKUP_PREFIX, delimiter: '/' }, ctx)
    const vaultRoot = await listAll(env.DST, { prefix: BACKUP_PREFIX, delimiter: '/', include: ['customMetadata'] }, ctx)
    addDst(vaultRoot.objects) // root backup.info copies
    const inVault = new Set(vaultRoot.prefixes)
    const { labels } = classifyBackupRoot(root.prefixes, root.objects, { now: started, skipLabels })
    const manifestKey = (label) => `${BACKUP_PREFIX}${label}/${LAST_FILE}`
    const incomplete = []
    let scanned = true
    for (const label of [...labels].reverse()) {
      if (inVault.has(`${BACKUP_PREFIX}${label}/`)) {
        if (!spend(ctx)) { scanned = false; status.capped = true; break }
        if (await env.DST.head(manifestKey(label))) break // complete, and so is every older one
      }
      incomplete.unshift(label)
    }
    const folders = []
    for (const label of scanned ? incomplete : []) {
      if (folders.filter((f) => f.finished).length >= FOLDERS_PER_RUN) break
      const src = await listAll(env.SRC, { prefix: `${BACKUP_PREFIX}${label}/` }, ctx)
      if (src.truncated) { status.capped = true; break }
      const finished = src.objects.some((o) => o.key === manifestKey(label)) // the same exact key as the planner
      if (finished && inVault.has(`${BACKUP_PREFIX}${label}/`)) {
        const have = await listAll(env.DST, { prefix: `${BACKUP_PREFIX}${label}/` }, ctx)
        if (have.truncated) { status.capped = true; break }
        addDst(have.objects)
      }
      folders.push({ label, src: src.objects, finished })
    }
    const unlisted = scanned ? incomplete.slice(folders.length) : []

    // Today's history copies of the info files.
    addDst((await listAll(env.DST, { prefix: `${HISTORY_PREFIX}${historyDay(started)}/` }, ctx)).objects)

    // --- plan (once) ------------------------------------------------------------------------------------
    const plan = planVault({
      now: started, archiveIds, skipLabels,
      srcArchiveRoot: { prefixes: srcArchiveRoot.prefixes, objects: srcArchiveRoot.objects },
      srcArchive, walWindow: win.window,
      srcBackupPrefixes: root.prefixes, srcBackupObjects: root.objects, folders, dst,
      limits: {
        maxObjects: num(env.MAX_OBJECTS, 2000),
        maxBytes: num(env.MAX_BYTES, 2 * 1024 ** 3),
        maxCalls: Math.max(0, ctx.maxOps - ctx.ops - ctx.reserve),
      },
    })
    for (const k of plan.rejected) note('rejected', k)
    for (const m of plan.mismatch) note('mismatch', m)
    status.ignored = plan.ignored.slice(0, LIST_MAX)
    status.heldBack = plan.heldBack.slice(0, LIST_MAX)
    status.skipped = plan.skipped.slice(0, LIST_MAX)
    if (plan.capped) status.capped = true

    // --- copy -------------------------------------------------------------------------------------------
    const copy = async (c) => {
      try {
        const r = await copyOne(env, c, ctx, FixedLengthStream)
        if (r === 'mismatch') { note('mismatch', { key: c.to, srcSize: c.size }); return false }
        if (r === 'vanished') status.vanished++ // removed by pgBackRest expiry since the listing
        else if (typeof r === 'number') { status.copied++; status.bytes += r }
        return true
      } catch (e) {
        note('failed', { key: c.to, error: String(e?.message ?? e).slice(0, 200) })
        return false
      }
    }
    // Each copy may cost a third call (a head after a refused put), so the loops reserve it.
    const room = (n = 1) => spend(ctx, n * (COPY_CALLS + 1), false) && clock() < ctx.deadline

    // WAL in key order, one at a time. On the first failure the WAL phase stops, so the vault never gets a
    // later WAL key ahead of a missing earlier one. (A mismatch is an existing key, so it leaves no gap.)
    const walCopies = plan.copies.filter((c) => c.kind === 'wal')
    let walDone = 0
    for (const c of walCopies) {
      if (!room()) { status.capped = true; break }
      const ok = await copy(c)
      if (!ok && !status.mismatch.some((m) => m.key === c.to)) break
      walDone++
    }
    const walLeft = walCopies.slice(walDone)
    status.backlogWal = plan.backlogWal + walLeft.length
    status.oldestUncopiedAge = walLeft.length
      ? Math.max(0, Math.floor((started - new Date(walLeft[0].uploaded).getTime()) / 1000))
      : plan.oldestUncopiedAge

    // Backup folders strictly oldest first, a few files at a time, backup.manifest only after the rest of its
    // folder. A folder that does not complete this run (failure, mismatch, budget) stops the newer ones, which
    // keeps the newest-first completeness check above correct.
    const byLabel = new Map()
    for (const c of plan.copies.filter((x) => x.kind === 'backup')) {
      if (!byLabel.has(c.label)) byLabel.set(c.label, [])
      byLabel.get(c.label).push(c)
    }
    const completed = new Set()
    const blocked = plan.mismatch.some((m) => m.key.startsWith(BACKUP_PREFIX))
    for (const f of blocked ? [] : folders.filter((x) => x.finished)) {
      const copies = byLabel.get(f.label) ?? [] // none, or no manifest planned: the folder is broken and blocks
      const body = copies.filter((c) => !c.last)
      const last = copies.find((c) => c.last)
      let allOk = true
      for (let i = 0; i < body.length && allOk; i += CONCURRENCY) {
        const batch = body.slice(i, i + CONCURRENCY)
        if (!room(batch.length)) { status.capped = true; allOk = false; break }
        if ((await Promise.all(batch.map(copy))).includes(false)) allOk = false
      }
      if (allOk && last && room()) allOk = await copy(last)
      else if (allOk && last) { status.capped = true; allOk = false }
      if (allOk && last) completed.add(f.label)
      if (!allOk || !last) break // not complete in the vault yet: newer folders wait
    }
    status.oldestUnvaultedBackupAge = unvaultedBackupAge({ now: started, folders: folders.filter((f) => f.finished), completed, unlisted })

    // Info files last: root copies, then today's history copy.
    for (const c of plan.copies.filter((x) => x.kind === 'info' || x.kind === 'history')) {
      if (!room()) { status.capped = true; break }
      await copy(c)
    }
  } catch (e) {
    status.error = String(e?.message ?? e).slice(0, 300)
  } finally {
    status.ok = !status.error && status.failedCount === 0 && status.mismatchCount === 0 && status.rejectedCount === 0
    if (status.ok) status.lastSuccessAt = status.lastRunAt
    status.ops = ctx.ops + STATUS_WRITES // counting both status writes
    status.durationMs = clock() - started
    const body = JSON.stringify(status)
    for (const [name, bucket] of [['SRC', env.SRC], ['DST', env.DST]]) {
      try {
        await bucket.put(STATUS_KEY, body, { httpMetadata: { contentType: 'application/json' } })
      } catch (e) {
        console.error(`vault-status.json write to ${name} failed: ${e?.message ?? e}`)
      }
    }
  }
  return status
}

/**
 * True when `n` more calls fit the budget with the status writes still reserved. With `take` (the default)
 * the calls are counted at once; the copy loops only ask (`take` false) and count each call as it is made.
 */
function spend(ctx, n = 1, take = true) {
  if (ctx.ops + n + ctx.reserve > ctx.maxOps) return false
  if (take) ctx.ops += n
  return true
}

/**
 * Copies one object the plan says is missing from the vault. Returns the bytes copied, 'present' (an
 * overlapping run copied it first), 'mismatch' or 'vanished'; throws on failure.
 */
async function copyOne(env, c, ctx, FixedLengthStream) {
  ctx.ops++
  const obj = await env.SRC.get(c.from)
  if (!obj) return 'vanished'
  // An R2 put needs a stream of known length: pipe the source body through a FixedLengthStream. When the put is
  // refused, release() cancels the source body so its connection is not left open. Cancelling the unread side
  // fails the pipe's pending write, and the pipe then cancels the source. An abort is only the fallback, for a
  // stream the put had already taken (cancel then refuses): an abort alone waits for that pending write, which
  // never ends when nobody reads the stream, and sent first it would stop the cancel from reaching the source.
  const { readable, writable } = new FixedLengthStream(obj.size)
  const abort = new AbortController()
  const piping = obj.body.pipeTo(writable, { signal: abort.signal })
  piping.catch(() => {})
  const release = () => { readable.cancel().catch(() => abort.abort()) }
  const options = {
    httpMetadata: obj.httpMetadata,
    customMetadata: { srcUploaded: obj.uploaded.toISOString(), srcEtag: obj.etag },
  }
  // Create only: R2 returns null instead of storing when the key already exists. The vault's bucket lock
  // refuses an overwrite on its own too; this guard also covers the time before the lock is set.
  if (!c.replace) options.onlyIf = new Headers({ 'If-None-Match': '*' })
  ctx.ops++
  let put
  try {
    put = await env.DST.put(c.to, readable, options)
  } catch (e) {
    release()
    if (c.replace) throw e
    // The bucket lock refuses an existing key with an error, not null: look before calling it a failure.
    ctx.ops++
    const have = await env.DST.head(c.to)
    if (!have) throw e
    return have.size === obj.size ? 'present' : 'mismatch'
  }
  if (put === null) {
    release()
    ctx.ops++
    const have = await env.DST.head(c.to)
    return have && have.size === obj.size ? 'present' : 'mismatch'
  }
  await piping
  if (put.size !== obj.size) throw new Error(`size after copy ${put.size}, expected ${obj.size}`)
  return obj.size
}

/**
 * The vault's WAL window: the two newest WAL folders of its newest allowed archive id, listed in full. Returns
 * the key to list the source after, the vault objects seen, and { id, newest } for the one step rule (null when
 * the vault holds no WAL yet).
 */
async function walWindow(dst, topPrefixes, archiveIds, ctx) {
  const historyId = (id) => Number(id.slice(id.indexOf('-') + 1))
  const ids = topPrefixes
    .map((p) => p.slice(ARCHIVE_PREFIX.length, -1))
    .filter((id) => archiveIds.includes(id))
    .sort((a, b) => historyId(a) - historyId(b))
  if (!ids.length) return { startAfter: undefined, dstObjects: [], window: null } // empty vault: copy from the start
  const idPrefix = `${ARCHIVE_PREFIX}${ids.at(-1)}/`
  const mid = await listAll(dst, { prefix: idPrefix, delimiter: '/' }, ctx)
  const dirs = mid.prefixes.filter((p) => /^[0-9A-F]{16}\/$/.test(p.slice(idPrefix.length))).sort().slice(-2)
  const dstObjects = [...mid.objects] // .history files of this archive id
  for (const d of dirs) dstObjects.push(...(await listAll(dst, { prefix: d }, ctx)).objects)
  return {
    // Keys after "<id>/<oldest window folder>" (no slash) include that folder itself.
    startAfter: dirs.length ? dirs[0].slice(0, -1) : idPrefix.slice(0, -1),
    dstObjects,
    window: dirs.length ? { id: ids.at(-1), newest: dirs.at(-1).slice(idPrefix.length, -1) } : null,
  }
}

/** Lists a prefix page by page. Every page is one call against the budget; it stops (truncated) when spent. */
async function listAll(bucket, options, ctx, maxPages = MAX_LIST_PAGES) {
  const objects = []
  const prefixes = []
  let cursor
  let pages = 0
  let stopped = false
  do {
    if (!spend(ctx)) { stopped = true; break }
    pages++
    const r = await bucket.list({ ...options, limit: 1000, ...(cursor ? { cursor } : {}) })
    for (const o of r.objects) {
      objects.push({ key: o.key, size: o.size, uploaded: o.uploaded, srcUploaded: o.customMetadata?.srcUploaded })
    }
    prefixes.push(...(r.delimitedPrefixes ?? []))
    cursor = r.truncated ? r.cursor : undefined
  } while (cursor && pages < maxPages)
  return { objects, prefixes, truncated: stopped || Boolean(cursor) }
}

async function readJson(bucket, key, ctx) {
  if (!spend(ctx)) return null
  try {
    const o = await bucket.get(key)
    return o ? JSON.parse(await o.text()) : null
  } catch {
    return null
  }
}

function num(v, fallback) {
  const n = Number(v)
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : fallback
}
