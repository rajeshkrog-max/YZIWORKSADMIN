import { useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { CARD, Badge, Chip, EmptyState, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { listPayments } from '../services/paymentsService'
import { errorMessage } from '../services/marketplaceApi'

const STATUS = {
  paid: ['ok', 'Paid'],
  failed: ['warn', 'Failed'],
  unpaid: ['muted', 'Not completed'],
}
const FILTERS = [
  ['all', 'All', () => true],
  ['paid', 'Paid', (p) => p.status === 'paid'],
  ['unused', 'Paid, interview not taken', (p) => p.status === 'paid' && !p.interviewUsed],
  ['failed', 'Failed', (p) => p.status === 'failed'],
  ['unpaid', 'Not completed', (p) => p.status === 'unpaid'],
  ['refund', 'Refund needed', (p) => p.extraPaymentIds.length > 0],
]
const rupees = (paise) => (paise == null ? '' : `₹${(paise / 100).toLocaleString('en-IN')}`)
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const CONFIRMED = { webhook: 'Confirmed by Razorpay', recheck: 'Found on a later check with Razorpay', page: 'Confirmed at checkout' }

function interviewLine(p) {
  if (p.status !== 'paid') return p.failureReason ? `Reason: ${p.failureReason.replace(/_/g, ' ')}` : ''
  if (!p.interviewUsed) return 'Interview not taken yet'
  return `Interview ${p.interviewStatus ? p.interviewStatus.replace(/_/g, ' ') : 'taken'}`
}

function Payments() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  useEffect(() => {
    listPayments().then((r) => (r.ok ? setData(r.data) : setError(errorMessage(r, "We couldn't load the payments. Please try again."))))
  }, [])
  const items = data?.items.filter(FILTERS.find(([key]) => key === filter)[2]) ?? []

  return (
    <>
      <PageHeader title="Payments" subtitle="All payments, newest first. Refunds are made in the Razorpay dashboard." />
      {error && <Notice tone="error" className="mt-6">{error}</Notice>}
      {!data && !error && <Spinner label="Loading payments" />}
      {data && (
        <>
          <p className="mt-6 text-sm text-fg/65">
            {data.totals.paid} paid ({rupees(data.totals.paidPaise)}) · {data.totals.failed} failed · {data.totals.unpaid} not completed
            {data.count > data.shown && ` · showing the newest ${data.shown} of ${data.count}`}
          </p>
          {data.totals.refundNeeded > 0 && (
            <Notice tone="warn" className="mt-4">
              {data.totals.refundNeeded === 1 ? 'One person was' : `${data.totals.refundNeeded} people were`} charged twice. See "Refund needed".
            </Notice>
          )}
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter payments">
            {FILTERS.map(([key, label]) => (
              <Chip key={key} on={filter === key} onClick={() => setFilter(key)}>{label}</Chip>
            ))}
          </div>
          <div className="mt-6">
            {items.length === 0 ? (
              <EmptyState icon="rupee" title={filter === 'all' ? 'No payments yet' : 'No payments match'}>
                {filter === 'all' ? 'Payments show here as soon as someone starts a checkout.' : 'Try another filter.'}
              </EmptyState>
            ) : (
              <ul className={`${CARD} divide-y divide-fg/[0.07] text-sm`}>
                {items.map((p) => (
                  <li key={p.orderId} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4">
                    <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                      <div className="font-bold">{p.name ?? p.email ?? 'No name'}</div>
                      {p.name && <div className="mt-0.5 break-all text-xs text-fg/70">{p.email ?? 'No email'}</div>}
                      <div className="mt-0.5 text-xs text-fg/55">{[p.phone, when(p.createdAt)].filter(Boolean).join(' · ')}</div>
                      <div className="mt-1 break-all text-xs text-fg/45">{p.paymentId ?? p.orderId}</div>
                      {p.extraPaymentIds.length > 0 && <div className="mt-1 break-all text-xs text-accent-orange-fg">Also charged: {p.extraPaymentIds.join(', ')}</div>}
                    </div>
                    <div className="w-full text-xs sm:w-44">
                      <div className="text-[10px] uppercase tracking-wide text-fg/40">Product</div>
                      <div className="mt-0.5 text-fg/80">{p.product ?? 'Meet Ai Sera interview'}</div>
                    </div>
                    <div className={`w-full text-xs text-fg/60 sm:w-56 ${interviewLine(p) ? '' : 'hidden sm:block'}`}>
                      <div>{interviewLine(p)}</div>
                      {p.confirmedBy && <div className="mt-0.5 text-fg/40">{CONFIRMED[p.confirmedBy]}</div>}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums">{rupees(p.amountPaise)}</span>
                      <Badge tone={STATUS[p.status][0]}>{STATUS[p.status][1]}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </>
  )
}

export default function HrPayments() {
  useEffect(() => {
    document.title = 'Payments · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate admin>
        {() => (
          <>
            <HrTabs />
            <Payments />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
