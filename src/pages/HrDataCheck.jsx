// The owner report (spec 0020, AC-14): stored records that break a field rule. Read only: no fix buttons,
// it changes nothing. Each row links to the screen that edits it, or says who can fix it.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, CARD, Badge, EmptyState, Notice, PageHeader, Spinner } from '../components/marketplace/ui'
import { getDataCheck } from '../services/fulfilmentService'
import { errorMessage } from '../services/marketplaceApi'

const KINDS = {
  user: 'Account',
  profile: 'Profile',
  skill: 'Skill',
  city: 'City',
  job: 'Job',
  requirement: 'Business requirement',
  employer: 'Business',
}

const FIELDS = {
  name: 'Name',
  email: 'Email',
  phone: 'Phone',
  birthDate: 'Date of birth',
  headline: 'Headline',
  about: 'About',
  linkedinUrl: 'LinkedIn link',
  portfolioUrl: 'Portfolio link',
  label: 'Name',
  title: 'Title',
  description: 'Description',
  responsibilities: 'Responsibilities',
  qualifications: 'Qualifications',
  workHours: 'Work hours',
  perks: 'Perks',
  payMinPaise: 'Pay from',
  payMaxPaise: 'Pay to',
  openings: 'Openings',
  experienceMinYears: 'Experience',
  durationValue: 'Duration',
  contactName: 'Contact name',
  contactPhone: 'Contact phone',
  website: 'Website',
}

const PERSON_ONLY = new Set(['user', 'profile'])

function FixCell({ item }) {
  if (item.fixPath) return <Link to={item.fixPath} className="text-accent-orange-fg underline underline-offset-2 hover:no-underline">Open</Link>
  return <span className="text-fg/50">{PERSON_ONLY.has(item.kind) ? 'Only the person can fix this' : 'No screen edits this yet'}</span>
}

function Page() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)

  const [run, setRun] = useState(0)
  useEffect(() => {
    let live = true
    getDataCheck().then((r) => {
      if (!live) return
      setBusy(false)
      if (r.ok) setData(r.data)
      else setError(errorMessage(r))
    })
    return () => {
      live = false
    }
  }, [run])
  const load = () => {
    setBusy(true)
    setError('')
    setRun((n) => n + 1)
  }

  const kinds = data ? Object.entries(data.counts) : []
  return (
    <>
      <PageHeader
        title="Data check"
        subtitle="Saved records that break a field rule added on 23 Dec. Nothing here is changed automatically: old values stay saveable until someone edits them."
        actions={<button type="button" className={BTN_GHOST} onClick={load} disabled={busy}>{busy ? 'Checking…' : 'Check again'}</button>}
      />
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {busy && !data && <Spinner />}
      {data && (
        <>
          <p className="mt-4 text-xs text-fg/50">Checked {new Date(data.scannedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. Personal values are not shown.</p>
          {kinds.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Counts">
              {kinds.map(([kind, n]) => <li key={kind}><Badge tone="warn">{KINDS[kind] ?? kind}: {n}</Badge></li>)}
            </ul>
          )}
          {data.items.length === 0 ? (
            <div className="mt-6"><EmptyState icon="check" title="Every saved record follows the rules">Nothing to fix.</EmptyState></div>
          ) : (
            <div className={`${CARD} mt-6 overflow-x-auto`}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Records that break a field rule</caption>
                <thead className="text-xs text-fg/55">
                  <tr className="border-b border-fg/10">
                    <th scope="col" className="px-4 py-3 font-medium">Record</th>
                    <th scope="col" className="px-4 py-3 font-medium">Field</th>
                    <th scope="col" className="px-4 py-3 font-medium">Rule broken</th>
                    <th scope="col" className="px-4 py-3 font-medium">Saved value</th>
                    <th scope="col" className="px-4 py-3 font-medium">Fix</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={`${item.kind}-${item.id}-${item.field}`} className="border-b border-fg/5 last:border-0 align-top">
                      <td className="px-4 py-3 whitespace-nowrap">{KINDS[item.kind] ?? item.kind}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{FIELDS[item.field] ?? item.field}</td>
                      <td className="px-4 py-3">{item.rule}</td>
                      <td className="px-4 py-3 max-w-xs break-words text-fg/70">{'value' in item ? item.value : <span className="text-fg/40">hidden (personal)</span>}</td>
                      <td className="px-4 py-3 whitespace-nowrap"><FixCell item={item} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {kinds.some(([kind, n]) => n > data.items.filter((i) => i.kind === kind).length) && (
            <p className="mt-3 text-xs text-fg/50">Only the first 500 of each kind are listed.</p>
          )}
        </>
      )}
    </>
  )
}

export default function HrDataCheck() {
  useEffect(() => {
    document.title = 'Data check · YZI Works'
  }, [])
  return (
    <MpShell wide>
      <HrGate admin>{() => (<><HrTabs /><Page /></>)}</HrGate>
    </MpShell>
  )
}
