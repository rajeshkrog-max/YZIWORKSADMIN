// Small HTTP helpers for /api/marketplace/* (spec 0007). Every answer carries Cache-Control: no-store
// and Vary: Cookie (AC-13), plus any Set-Cookie the session layer queued on `res.mpHeaders`.
import { MarketplaceError } from '../db/errors.js'

export const JSON_LIMIT = 64 * 1024

function baseHeaders(res, extra) {
  return {
    'Cache-Control': 'no-store',
    Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff',
    ...(res.mpHeaders ?? {}),
    ...extra,
  }
}

export function send(res, status, body, headers = {}) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, baseHeaders(res, { 'Content-Type': 'application/json; charset=utf-8', ...headers }))
  res.end(JSON.stringify(body))
}

/** A download (the import error CSV). */
export function sendDownload(res, { body, fileName, contentType }) {
  const safeName = String(fileName).replace(/[^A-Za-z0-9._ -]/g, '_')
  res.writeHead(200, baseHeaders(res, { 'Content-Type': contentType, 'Content-Disposition': `attachment; filename="${safeName}"` }))
  res.end(body)
}

/** The raw body, at most `limit` bytes. Past it: drains the rest and throws 413 `tooLarge`. */
export function readRaw(req, limit, tooLarge = 'too_large') {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let over = false
    req.on('data', (chunk) => {
      if (over) return
      total += chunk.length
      if (total > limit) {
        over = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => (over ? reject(new MarketplaceError(413, { error: tooLarge })) : resolve(Buffer.concat(chunks))))
    req.on('error', reject)
  })
}

/** A JSON object body (at most 64 KB), or 422 invalid_json. An empty body is {}. */
export async function readJson(req) {
  const buf = await readRaw(req, JSON_LIMIT)
  if (!buf.length) return {}
  try {
    const value = JSON.parse(buf.toString('utf8'))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // fall through
  }
  throw new MarketplaceError(422, { error: 'invalid_json' })
}

/** The leading number of a "1001-cashier-pune" path part. */
export function refOf(part) {
  const m = /^(\d{1,10})(?:-|$)/.exec(String(part ?? ''))
  return m ? Number(m[1]) : NaN
}
