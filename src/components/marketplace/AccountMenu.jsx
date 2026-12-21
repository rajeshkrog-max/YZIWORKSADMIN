import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from './icons'
import { PersonAvatar } from './ui'
import { isBusinessOnly, showWorkerMenus } from './menuRules'

/**
 * The signed in person's menu (spec 0008 AC-1): who they are, then what fits the account (see menuRules.js):
 * Dashboard and My profile for talent, My Requirements and My business for a business, Recruitment workspace for
 * recruitment staff, and Sign out. Used by the marketplace header (MpShell) and the main site Navbar, so both match.
 */
const ITEM = 'flex items-center gap-2.5 px-4 py-2.5 text-sm text-fg/80 hover:bg-fg/[0.05] hover:text-fg'

export default function AccountMenu({ me, onSignOut }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !box.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-full border border-fg/12 bg-fg/[0.04] py-1 pl-1 pr-2.5 text-sm text-fg/85 hover:border-fg/25 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
      >
        <PersonAvatar name={me.name} email={me.email} className="h-7 w-7 text-xs" />
        <span className="hidden max-w-[9rem] truncate sm:inline">{me.name?.split(' ')[0] || me.email}</span>
        <Icon name="chevronDown" className={`h-4 w-4 text-fg/50 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-fg/10 bg-card shadow-2xl shadow-black/40 light:shadow-black/10">
          <div className="border-b border-fg/10 px-4 py-3">
            <p className="truncate text-sm font-medium">{me.name || 'Your account'}</p>
            {me.email && <p className="truncate text-xs text-fg/55">{me.email}</p>}
          </div>
          {showWorkerMenus(me) && (
            <>
              <Link role="menuitem" to="/dashboard" onClick={() => setOpen(false)} className={ITEM}>
                <Icon name="briefcase" className="h-4 w-4 text-fg/45" /> Dashboard
              </Link>
              <Link role="menuitem" to="/profile" onClick={() => setOpen(false)} className={ITEM}>
                <Icon name="users" className="h-4 w-4 text-fg/45" /> My profile
              </Link>
            </>
          )}
          {isBusinessOnly(me) && (
            <Link role="menuitem" to="/business/requirements" onClick={() => setOpen(false)} className={ITEM}>
              <Icon name="briefcase" className="h-4 w-4 text-fg/45" /> My Requirements
            </Link>
          )}
          {me.employer && (
            <Link role="menuitem" to="/business" onClick={() => setOpen(false)} className={ITEM}>
              <Icon name="building" className="h-4 w-4 text-fg/45" /> My business
            </Link>
          )}
          {me.roles?.hr && (
            <Link role="menuitem" to="/recruitment/jobs" onClick={() => setOpen(false)} className={ITEM}>
              <Icon name="grid" className="h-4 w-4 text-fg/45" /> Recruitment workspace
            </Link>
          )}
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-fg/80 hover:bg-fg/[0.05] hover:text-fg"
          >
            <Icon name="logOut" className="h-4 w-4 text-fg/45" /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}
