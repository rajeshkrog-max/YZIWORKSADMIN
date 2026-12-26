import { useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { CARD, Chip, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { getUsage } from '../services/fulfilmentService'
import { errorMessage } from '../services/marketplaceApi'

function Bars({ values }) {
  const max = Math.max(...values, 1)
  return (
    <div className="flex h-12 items-end gap-px" aria-hidden="true">
      {values.map((v, i) => <span key={i} className="flex-1 rounded-t-sm bg-gradient-to-t from-yzi-orange to-yzi-pink" style={{ height: `${Math.max((v / max) * 100, v ? 8 : 2)}%`, opacity: v ? 1 : 0.2 }} />)}
    </div>
  )
}

function Page() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    getUsage(days).then((r) => (r.ok ? setData(r.data) : setError(errorMessage(r))))
  }, [days])
  return (
    <>
      <PageHeader title="Usage" subtitle="Counted from our own database, by India day. No tracking script is used. Visits and page views are in Cloudflare analytics." />
      <div className="mt-6 flex gap-2" role="group" aria-label="Period">
        {[7, 30, 90].map((d) => <Chip key={d} on={days === d} onClick={() => { setData(null); setDays(d) }}>Last {d} days</Chip>)}
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {!data && !error && <Spinner />}
      {data && (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.series.map((s) => (
            <li key={s.key} className={`${CARD} p-5`}>
              <p className="text-xs text-fg/55">{s.label}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">{s.total}</p>
              <div className="mt-3"><Bars values={s.values} /></div>
              <p className="mt-1 text-[11px] text-fg/40">{data.days[0]} to {data.days[data.days.length - 1]}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export default function HrUsage() {
  useEffect(() => {
    document.title = 'Usage · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate admin>{() => (<><HrTabs /><Page /></>)}</HrGate>
    </MpShell>
  )
}
