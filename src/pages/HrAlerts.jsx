import { useCallback, useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { addAlertDevice, alertsSupported, currentSubscription, getAlerts, removeAlertDevice, sendAlertTest, subscribeThisBrowser } from '../services/alertsService'
import { errorMessage } from '../services/marketplaceApi'

function Page() {
  const [state, setState] = useState(null)
  const [here, setHere] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ tone: '', text: '' })

  const load = useCallback(async () => {
    const r = await getAlerts()
    if (!r.ok) return setMessage({ tone: 'error', text: errorMessage(r) })
    setState(r.data)
    const sub = await currentSubscription()
    setHere(sub?.endpoint ?? null)
  }, [])
  useEffect(() => {
    getAlerts().then(async (r) => {
      if (!r.ok) return setMessage({ tone: 'error', text: errorMessage(r) })
      setState(r.data)
      setHere((await currentSubscription())?.endpoint ?? null)
    })
  }, [])

  async function turnOn() {
    setBusy(true)
    setMessage({ tone: '', text: '' })
    const got = await subscribeThisBrowser(state.publicKey)
    if (!got.ok) setMessage({ tone: 'error', text: got.error })
    else {
      const r = await addAlertDevice(got.subscription.toJSON(), navigator.userAgent.includes('Mobile') ? 'Phone' : 'Computer')
      setMessage(r.ok ? { tone: 'ok', text: 'Done. This device will get alerts.' } : { tone: 'error', text: errorMessage(r) })
    }
    await load()
    setBusy(false)
  }
  async function turnOff() {
    setBusy(true)
    const sub = await currentSubscription()
    if (sub) {
      await removeAlertDevice(sub.endpoint)
      await sub.unsubscribe()
    }
    await load()
    setBusy(false)
  }
  async function test() {
    setBusy(true)
    const r = await sendAlertTest()
    setMessage(r.ok ? { tone: r.data.sent ? 'ok' : 'error', text: r.data.sent ? 'Test sent. It should appear in a few seconds.' : 'Nothing was sent. Turn alerts on for this device first.' } : { tone: 'error', text: errorMessage(r) })
    setBusy(false)
  }

  if (!state && !message.text) return <Spinner />
  const mine = state?.devices.some((d) => d.endpoint === here)
  return (
    <>
      <PageHeader title="Alerts" subtitle="Get a notification on your phone or computer when something needs you: a new business to approve, a new hiring requirement, or an interview report that failed." />
      {message.text && <Notice tone={message.tone === 'ok' ? 'ok' : 'error'} className="mt-4">{message.text}</Notice>}
      {state && !state.enabled && <Notice tone="error" className="mt-4">Alerts are not switched on for this server yet.</Notice>}
      {state && (
        <div className={`${CARD} mt-6 max-w-xl p-5`}>
          {!alertsSupported() ? (
            <p className="text-sm text-fg/70">This browser cannot show notifications. On an iPhone, add YZI Works to the Home Screen first, then open it from there.</p>
          ) : (
            <>
              <p className="text-sm text-fg/70">{mine ? 'This device gets alerts.' : 'This device does not get alerts yet.'}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                {mine ? (
                  <>
                    <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={test}>Send a test</button>
                    <button type="button" className={BTN_GHOST} disabled={busy} onClick={turnOff}>Turn off here</button>
                  </>
                ) : (
                  <button type="button" className={BTN_PRIMARY} disabled={busy || !state.enabled} onClick={turnOn}>Turn on alerts here</button>
                )}
              </div>
            </>
          )}
          <p className="mt-4 text-xs text-fg/50">{state.devices.length} device{state.devices.length === 1 ? '' : 's'} signed up under your account.</p>
        </div>
      )}
    </>
  )
}

export default function HrAlerts() {
  useEffect(() => {
    document.title = 'Alerts · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate admin>{() => (<><HrTabs /><Page /></>)}</HrGate>
    </MpShell>
  )
}
