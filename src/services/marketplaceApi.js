// The one way the browser talks to /api/marketplace (spec 0007). Same site cookies only; every write
// carries X-YZI-Client: web, which the server requires with a same site Origin (AC-23).
// → { ok, status, data } where data is the JSON body (or null).

const FRIENDLY = 'Something went wrong. Please try again.'

export async function mpFetch(path, { method = 'GET', json, raw, rawType = 'application/octet-stream', headers: extra, signal, cache = 'no-store' } = {}) {
  const headers = { ...extra }
  let body
  if (method !== 'GET') headers['X-YZI-Client'] = 'web'
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  } else if (raw !== undefined) {
    headers['Content-Type'] = rawType
    body = raw
  }
  try {
    const res = await fetch(path, { method, headers, body, credentials: 'same-origin', cache, signal })
    const data = res.headers.get('content-type')?.includes('application/json') ? await res.json().catch(() => null) : null
    return { ok: res.ok, status: res.status, data }
  } catch (err) {
    if (err?.name === 'AbortError') return { ok: false, status: 0, aborted: true, data: null }
    return { ok: false, status: 0, data: { error: 'network', message: "We couldn't reach the server. Check your connection and try again." } }
  }
}

/** A message a person can read, from a failed answer. */
export function errorMessage(result, fallback = FRIENDLY) {
  return result?.data?.message || fallback
}
