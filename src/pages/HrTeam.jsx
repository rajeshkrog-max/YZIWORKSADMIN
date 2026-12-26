import { useEffect, useState } from 'react'
import MpShell from '../components/marketplace/MpShell'
import HrGate, { HrTabs } from '../components/marketplace/HrGate'
import { BTN_GHOST, BTN_PRIMARY, CARD, Badge, Field, INPUT, Notice, PageHeader, PersonAvatar, SELECT, Spinner } from '../components/marketplace/ui'
import Icon from '../components/marketplace/icons'
import { formatDate } from '../components/marketplace/format'
import { grantTeamRole, listTeam, revokeTeamRole } from '../services/hrJobsService'
import { errorMessage } from '../services/marketplaceApi'
import { email as emailKind } from '../../netlify/lib/fields/kinds.js'

function teamError(r) {
  switch (r.data?.error) {
    case 'no_account':
      return 'That account has been closed, so it cannot be given a role.'
    case 'invalid':
      return r.data?.message || 'That does not look like a valid email address. Check the spelling.'
    case 'conflict':
      return 'They already have that role.'
    case 'owner_cannot_be_revoked':
      return 'An owner cannot be removed here.'
    case 'forbidden':
      return 'Only owners signed in with Google can do this. Sign out and sign in with Google.'
    default:
      return errorMessage(r)
  }
}

function Team() {
  const [items, setItems] = useState(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('hr')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => listTeam().then((r) => (r.ok ? setItems(r.data.items) : setError(teamError(r))))
  useEffect(() => {
    load()
  }, [])

  async function grant(e) {
    e.preventDefault()
    setError('')
    // Spec 0020 (AC-7): the shared email rule first; the server also checks the domain can get mail.
    const rule = emailKind.safeParse(email)
    if (!rule.success) return setError(rule.error.issues[0].message)
    setBusy(true)
    const r = await grantTeamRole({ email: rule.data, role })
    setBusy(false)
    if (!r.ok) return setError(teamError(r))
    setEmail('')
    load()
  }

  async function revoke(userId) {
    setError('')
    const r = await revokeTeamRole(userId)
    if (!r.ok) return setError(teamError(r))
    load()
  }

  return (
    <>
      <PageHeader title="Team" subtitle="Recruitment can import, edit and switch requirements and see who applied. Admin can do everything. You can add someone before they have an account: they open yziworks.com/signin, sign in with Google using that exact email, and the role starts working at once." />
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <section>
          <h2 className="mb-3 text-sm font-medium text-fg/60">People with a role</h2>
          {error && <Notice tone="error" className="mb-4">{error}</Notice>}
          {!items && !error && <Spinner />}
          {items && (
            <ul className={`${CARD} divide-y divide-fg/[0.07]`}>
              {items.length === 0 && <li className="px-5 py-8 text-center text-sm text-fg/55">Nobody has a role yet.</li>}
              {items.map((g) => (
                <li key={g.grantId} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <PersonAvatar name={g.name} email={g.email} className="h-10 w-10 text-sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{g.name || g.email}</span>
                      <Badge tone={g.role === 'hr' ? 'info' : 'brand'}>{g.role === 'hr' ? 'Recruitment' : 'Admin'}</Badge>
                      {!g.emailVerified && <Badge tone="warn">Waiting for first Google sign in</Badge>}
                    </div>
                    <div className="mt-0.5 truncate text-sm text-fg/55">{g.email} · since {formatDate(g.grantedAt)}</div>
                  </div>
                  <button type="button" className={BTN_GHOST} onClick={() => revoke(g.userId)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <form onSubmit={grant} className={`${CARD} space-y-4 p-5 sm:p-6 lg:sticky lg:top-[calc(3rem+4rem+1.5rem)]`}>
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-yzi-orange/20 to-yzi-pink/15 text-accent-orange-fg"><Icon name="users" className="h-5 w-5" /></span>
            <div>
              <h2 className="text-base font-semibold">Give someone a role</h2>
              <p className="text-xs text-fg/50">Works from their first Google sign in. Check the spelling: the role goes to whoever owns that email.</p>
            </div>
          </div>
          <Field label="Email" htmlFor="team-email">
            <input id="team-email" type="email" className={INPUT} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" required />
          </Field>
          <Field label="Role" htmlFor="team-role">
            <select id="team-role" className={SELECT} value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="hr">Recruitment</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <button type="submit" className={`${BTN_PRIMARY} w-full`} disabled={busy}>{busy ? 'Saving…' : 'Give role'}</button>
        </form>
      </div>
    </>
  )
}

export default function HrTeam() {
  useEffect(() => {
    document.title = 'Team · YZI Works'
  }, [])
  return (
    <MpShell>
      <HrGate owner>
        {() => (
          <>
            <HrTabs />
            <Team />
          </>
        )}
      </HrGate>
    </MpShell>
  )
}
