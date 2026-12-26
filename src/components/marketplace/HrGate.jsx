import { Link, useLocation } from 'react-router-dom'
import { BTN_PRIMARY, EmptyState, Spinner } from './ui'
import Icon from './icons'
import { useMe } from './useMe'

/** Shows `children(me)` only to HR (admins and owners with `admin`, owners with `owner`). The server checks again. */
export default function HrGate({ children, owner = false, admin = false }) {
  const { me, loading } = useMe()
  const location = useLocation()
  if (loading) return <Spinner />
  if (!me) {
    return (
      <div className="mx-auto max-w-lg">
        <EmptyState
          icon="lock"
          title="Please sign in"
          action={<Link to={`/signin?next=${encodeURIComponent(location.pathname)}`} className={BTN_PRIMARY}>Sign in</Link>}
        >
          This area is for the YZI team.
        </EmptyState>
      </div>
    )
  }
  const allowed = owner ? me.roles?.owner : admin ? me.roles?.admin || me.roles?.owner : me.roles?.hr
  if (!allowed) {
    return (
      <div className="mx-auto max-w-lg">
        <EmptyState icon="shield" title="You don't have access to this page">
          {owner ? 'Only owners signed in with Google can manage the team.' : admin ? 'Only admins and owners can see this page.' : 'Ask an owner to give your account the Recruitment role.'}
        </EmptyState>
      </div>
    )
  }
  return children(me)
}

/** The recruitment workspace's section switcher, a segmented control under the page header. */
export function HrTabs() {
  const { me } = useMe()
  const { pathname } = useLocation()
  const tabs = [
    ['/recruitment/jobs', 'Requirements', 'briefcase'],
    ['/recruitment/intake', 'Add from JD', 'sparkles'],
    ['/recruitment/applications', 'Applications', 'users'],
    ['/recruitment/web-applications', 'Work page CVs', 'file'],
    ['/recruitment/import', 'Import', 'upload'],
    ['/recruitment/lists', 'Lists', 'layers'],
    ...(me?.roles?.admin || me?.roles?.owner ? [['/recruitment/employers', 'Businesses', 'building'], ['/recruitment/matching', 'Matching', 'sparkles'], ['/recruitment/engagements', 'Placements', 'users'], ['/recruitment/payments', 'Payments', 'rupee'], ['/recruitment/usage', 'Usage', 'layers'], ['/recruitment/data-check', 'Data check', 'check'], ['/recruitment/alerts', 'Alerts', 'bell']] : []),
    ...(me?.roles?.owner ? [['/recruitment/team', 'Team', 'shield']] : []),
  ]
  const current = (to) => pathname.startsWith(to) || (to === '/recruitment/import' && pathname.startsWith('/recruitment/imports'))
  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-orange-fg">Recruitment workspace</p>
      <nav aria-label="Recruitment" className="inline-flex max-w-full flex-wrap rounded-3xl border border-fg/10 bg-fg/[0.03] p-1">
        {tabs.map(([to, label, icon]) => (
          <Link
            key={to}
            to={to}
            aria-current={current(to) ? 'page' : undefined}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60 ${
              current(to) ? 'bg-card font-medium text-fg shadow-sm ring-1 ring-fg/10' : 'text-fg/60 hover:text-fg'
            }`}
          >
            <Icon name={icon} className="h-4 w-4" />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  )
}
