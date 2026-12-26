// Owner alerts as browser notifications (Web Push). Subscriptions live in a small JSON file next to the
// Sera data, not in the marketplace database, so an alert about a broken database can still go out.
// Off until VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set. Nothing here ever throws into a request.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const file = () => path.join(process.env.SERA_DATA_DIR || path.join(here, 'data'), 'push-subscriptions.json')

// Only the push services browsers use. The server posts to the endpoint a browser hands over, so the
// host is checked before anything is stored.
const ALLOWED_HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/]
const MAX_DEVICES = 20

export const pushEnabled = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
export const pushPublicKey = () => process.env.VAPID_PUBLIC_KEY || ''

function read() {
  try {
    const list = JSON.parse(readFileSync(file(), 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function write(list) {
  const target = file()
  mkdirSync(path.dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(list), { mode: 0o600 })
  renameSync(tmp, target)
}

/** A subscription as the browser gives it, or null when it is not one we will post to. */
export function cleanSubscription(raw) {
  const endpoint = typeof raw?.endpoint === 'string' ? raw.endpoint : ''
  const p256dh = raw?.keys?.p256dh
  const auth = raw?.keys?.auth
  if (!endpoint || endpoint.length > 1000 || typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) return null
  let url
  try {
    url = new URL(endpoint)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.some((re) => re.test(url.hostname))) return null
  return { endpoint, keys: { p256dh, auth } }
}

/** Remember a device for one person. Returns false when the subscription is refused or the list is full. */
export function addDevice(userId, raw, label) {
  const sub = cleanSubscription(raw)
  if (!sub) return false
  const list = read().filter((d) => d.endpoint !== sub.endpoint)
  if (list.filter((d) => d.userId === userId).length >= MAX_DEVICES || list.length >= 200) return false
  list.push({ ...sub, userId, label: String(label || 'Browser').slice(0, 60), addedAt: new Date().toISOString() })
  write(list)
  return true
}

export function removeDevice(userId, endpoint) {
  const list = read()
  const next = list.filter((d) => !(d.endpoint === endpoint && d.userId === userId))
  if (next.length !== list.length) write(next)
  return next.length !== list.length
}

export const devicesOf = (userId) => read().filter((d) => d.userId === userId).map((d) => ({ endpoint: d.endpoint, label: d.label, addedAt: d.addedAt }))

/** Send to every device (or one person's). Resolves { sent, failed }; dead subscriptions are dropped. */
// web-push loads on first use, so a missing or broken package can never stop the Sera backend from starting.
let webpush = null
async function loadWebPush() {
  webpush ??= await import('web-push')
  return webpush
}

export async function sendPush({ title, body, url = '/hr/jobs', tag = 'yzi' }, { userId, send } = {}) {
  const out = { sent: 0, failed: 0 }
  if (!pushEnabled()) return out
  try {
    const wp = await loadWebPush()
    send ??= wp.sendNotification
    wp.setVapidDetails(process.env.VAPID_SUBJECT || 'https://yziworks.com', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
    const targets = read().filter((d) => !userId || d.userId === userId)
    const dead = new Set()
    const payload = JSON.stringify({ title: String(title).slice(0, 80), body: String(body || '').slice(0, 200), url, tag })
    await Promise.all(
      targets.map(async (d) => {
        try {
          await send({ endpoint: d.endpoint, keys: d.keys }, payload, { TTL: 60 * 60 * 12, urgency: 'high', timeout: 10000 })
          out.sent += 1
        } catch (err) {
          out.failed += 1
          if (err?.statusCode === 404 || err?.statusCode === 410) dead.add(d.endpoint)
        }
      }),
    )
    if (dead.size) write(read().filter((d) => !dead.has(d.endpoint)))
  } catch {
    out.failed += 1
  }
  return out
}
