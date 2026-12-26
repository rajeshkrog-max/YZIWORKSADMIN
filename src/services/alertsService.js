// Browser notifications for admins and owners (alerts). The server holds the keys; the browser only
// registers a device through the service worker in /sw.js.
import { mpFetch } from './marketplaceApi'

export const getAlerts = () => mpFetch('/api/marketplace/hr/alerts')
export const addAlertDevice = (subscription, label) => mpFetch('/api/marketplace/hr/alerts/subscribe', { method: 'POST', json: { subscription, label } })
export const removeAlertDevice = (endpoint) => mpFetch('/api/marketplace/hr/alerts/unsubscribe', { method: 'POST', json: { endpoint } })
export const sendAlertTest = () => mpFetch('/api/marketplace/hr/alerts/test', { method: 'POST', json: {} })

export const alertsSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function keyBytes(base64Url) {
  const pad = '='.repeat((4 - (base64Url.length % 4)) % 4)
  const raw = atob((base64Url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** The push subscription of this browser, or null. */
export async function currentSubscription() {
  if (!alertsSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration('/sw.js')
  return reg ? reg.pushManager.getSubscription() : null
}

/** Ask permission, register the worker and subscribe this browser. Resolves { ok, error?, subscription? }. */
export async function subscribeThisBrowser(publicKey) {
  if (!alertsSupported()) return { ok: false, error: 'This browser cannot show notifications.' }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { ok: false, error: 'Notifications are blocked for this site. Allow them in the browser settings and try again.' }
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const existing = await reg.pushManager.getSubscription()
  const subscription = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }))
  return { ok: true, subscription }
}
