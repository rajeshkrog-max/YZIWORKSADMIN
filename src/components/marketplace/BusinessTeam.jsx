import { useEffect, useState } from 'react'
import { BTN_GHOST, BTN_PRIMARY, Badge, CARD, Field, INPUT, Notice, PersonAvatar, Skeleton } from './ui'
import { getBusinessTeam, inviteBusinessMember, removeBusinessMember } from '../../services/businessService'
import { errorMessage } from '../../services/marketplaceApi'
import { email as emailKind } from '../../../netlify/lib/fields/kinds.js'

/** The people on this business (spec 0014). The owner adds colleagues by email; they sign in with Google using that email. */
export default function BusinessTeam() {
  const [team, setTeam] = useState(null)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    getBusinessTeam().then((r) => setTeam(r.ok ? r.data : { items: [], canManage: false, max: 10, failed: true }))
  }, [])

  async function reload() {
    const r = await getBusinessTeam()
    if (r.ok) setTeam(r.data)
  }
  async function add(e) {
    e.preventDefault()
    setError('')
    setNote('')
    // Spec 0020 (AC-7): the shared email rule first; the server also checks the domain can get mail.
    const rule = emailKind.safeParse(email)
    if (!rule.success) return setError(rule.error.issues[0].message)
    setBusy(true)
    const r = await inviteBusinessMember(rule.data)
    setBusy(false)
    if (!r.ok) return setError(r.data?.message || (r.data?.error === 'invalid' ? 'Please enter a valid email address.' : errorMessage(r)))
    setNote(`${r.data.email} is added. They sign in at yziworks.com/signin with Google using this exact email and the business is there.`)
    setEmail('')
    reload()
  }
  async function remove(member) {
    setError('')
    setNote('')
    const r = await removeBusinessMember(member.userId)
    if (!r.ok) return setError(errorMessage(r))
    reload()
  }

  if (!team) return <section className={`${CARD} p-5 sm:p-6`}><Skeleton className="h-5 w-40" /></section>
  if (team.failed) return null
  return (
    <section className={`${CARD} space-y-4 p-5 sm:p-6`} aria-label="Team">
      <div>
        <h2 className="text-base font-semibold">Team</h2>
        <p className="mt-1 text-sm text-fg/60">People who can send and follow requirements for this business.</p>
      </div>
      <ul className="divide-y divide-fg/10">
        {team.items.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <PersonAvatar name={m.name} email={m.email} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{m.name || m.email}{m.you ? ' (you)' : ''}</p>
                {m.name && <p className="truncate text-xs text-fg/55">{m.email}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{m.role === 'owner' ? 'Owner' : 'Member'}</Badge>
              {m.waiting && <Badge tone="warn">Waiting for first Google sign in</Badge>}
              {team.canManage && m.role !== 'owner' && <button type="button" className={BTN_GHOST} onClick={() => remove(m)}>Remove</button>}
            </div>
          </li>
        ))}
      </ul>
      {team.canManage && team.items.length < team.max && (
        <form onSubmit={add} className="space-y-2" noValidate>
          <Field label="Add a colleague by email" htmlFor="team-email" hint="They must sign in with Google using this exact email.">
            <div className="flex flex-wrap gap-2">
              <input id="team-email" type="email" className={`${INPUT} min-w-0 flex-1`} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} placeholder="name@company.com" disabled={busy} />
              <button type="submit" className={BTN_PRIMARY} disabled={busy || !email.trim()}>{busy ? 'Adding…' : 'Add'}</button>
            </div>
          </Field>
        </form>
      )}
      {note && <Notice tone="info">{note}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  )
}
