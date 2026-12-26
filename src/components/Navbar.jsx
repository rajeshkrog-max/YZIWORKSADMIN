import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import Logo from './Logo'
import ChoiceModal from './ChoiceModal'
import ThemeToggle from '../theme/ThemeToggle'
import { useMe } from './marketplace/useMe'
import AccountMenu from './marketplace/AccountMenu'
import { mainLinks } from './marketplace/menuRules'
import { signOut } from '../services/marketplaceAuthService'

// Desktop nav links: on hover/focus a thin orange→blue underline grows from the
// centre with a soft neon glow (weaker in light theme). It lives on ::after, so
// the link's box never changes size — no layout shift.
const NAV_LINK_CLASS = [
  'relative rounded-sm transition-colors duration-200 hover:text-fg focus-visible:text-fg',
  'focus-visible:outline-none',
  "after:content-[''] after:absolute after:left-0 after:right-0 after:-bottom-1.5 after:h-[2px] after:rounded-full",
  'after:bg-gradient-to-r after:from-yzi-orange after:to-yzi-blue',
  'after:origin-center after:transition-transform after:duration-200 motion-reduce:after:transition-none',
  'after:shadow-[0_0_8px_rgba(255,94,0,0.85),0_0_16px_rgba(59,130,246,0.75)]',
  'light:after:shadow-[0_0_5px_rgba(255,94,0,0.35),0_0_9px_rgba(59,130,246,0.3)]',
].join(' ')
const IDLE = 'after:scale-x-0 hover:after:scale-x-100 focus-visible:after:scale-x-100'
// The current page keeps its underline, as in the marketplace header (MpShell).
const navLink = ({ isActive }) => `${NAV_LINK_CLASS} ${isActive ? 'text-fg after:scale-x-100' : IDLE}`
const mobileLink = ({ isActive }) => `block py-2 ${isActive ? 'font-medium text-fg' : 'text-fg/90'}`

const isLinkActive = (to, isActive, pathname) =>
  isActive ||
  (to.startsWith('/recruitment') && pathname.startsWith('/recruitment')) ||
  (to === '/business/requirements' && pathname.startsWith('/business/requirements')) ||
  (to === '/business' && pathname.startsWith('/business/talent'))

function Navbar({ onSignOut, keepReturnTo = false }) {
  const [isChoiceOpen, setIsChoiceOpen] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const location = useLocation()
  const { me } = useMe()
  const links = mainLinks(me)
  const handleSignOut = onSignOut || (() => signOut())
  const onSignIn = location.pathname === '/signin'
  const signInTo = keepReturnTo && !onSignIn
    ? `/signin?next=${encodeURIComponent(location.pathname + location.search)}`
    : '/signin'

  return (
    <>
      <nav className="fixed top-11 md:top-12 left-0 w-full z-[60] bg-pure/80 backdrop-blur-md border-b border-fg/10">
        {/* md:pr-[92px] reserves room for the corner toggle until the side
            margins of the max-w-6xl row are wide enough to hold it (≥1336px). */}
        <div className="max-w-6xl mx-auto px-5 md:pr-[92px] min-[1336px]:pr-5 h-16 flex items-center justify-between">
          
          {/* Logo */}
          <div className="flex items-center">
            <Link to="/" aria-label="YZI Works home" className="flex items-center shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60">
              <Logo className="h-10 md:h-12" />
            </Link>
          </div>

          {/* Desktop Menu */}
          <div className="hidden md:flex items-center gap-8 text-sm text-fg/80">
            {/* Spec 0008 AC-1: one shared menu across the whole site (MpShell renders this Navbar too). */}
            {links.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/business'}
                className={({ isActive }) => navLink({ isActive: isLinkActive(to, isActive, location.pathname) })}
              >
                {label}
              </NavLink>
            ))}
          </div>

          {/* Desktop account and CTA (spec 0008 AC-1): Sign in and Sign up for guests; the account menu for
              signed in people. */}
          <div className="hidden md:flex items-center gap-4">
          {me ? (
            <AccountMenu me={me} onSignOut={handleSignOut} />
          ) : (
            <Link to={signInTo} className={`${NAV_LINK_CLASS} ${IDLE} text-sm text-fg/80`}>Sign in</Link>
          )}
          {!me && (
            <button
              onClick={() => setIsChoiceOpen(true)}
              className="px-5 py-2 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white text-sm font-medium hover:scale-105 transition-transform"
            >
              Sign up
            </button>
          )}
          </div>

          {/* Mobile: theme toggle, the account menu when signed in, and the hamburger */}
          <div className="md:hidden flex items-center gap-3">
            <ThemeToggle variant="compact" />
            {me && <AccountMenu me={me} onSignOut={handleSignOut} />}
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-expanded={isMobileMenuOpen}
              aria-label="Menu"
              className="flex flex-col gap-1.5 p-2"
            >
              <span className={`w-6 h-0.5 bg-fg transition-all ${isMobileMenuOpen ? 'rotate-45 translate-y-2' : ''}`}></span>
              <span className={`w-6 h-0.5 bg-fg transition-all ${isMobileMenuOpen ? 'opacity-0' : ''}`}></span>
              <span className={`w-6 h-0.5 bg-fg transition-all ${isMobileMenuOpen ? '-rotate-45 -translate-y-2' : ''}`}></span>
            </button>
          </div>
        </div>

        {/* Desktop theme toggle — pinned to the header's right corner */}
        <div className="hidden md:flex absolute right-5 top-8 -translate-y-1/2">
          <ThemeToggle variant="compact" />
        </div>

        {/* Mobile Menu — now mirrors the desktop menu exactly */}
        {isMobileMenuOpen && (
          <div className="md:hidden bg-pure/95 border-t border-fg/10 px-5 py-6 space-y-4">
            {/* Same items and order as the desktop row (spec 0008 AC-1); My profile and Sign out live in the
                account menu beside the hamburger. */}
            {links.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/business'}
                onClick={() => setIsMobileMenuOpen(false)}
                className={({ isActive }) => mobileLink({ isActive: isLinkActive(to, isActive, location.pathname) })}
              >
                {label}
              </NavLink>
            ))}
            {!me && <Link to={signInTo} onClick={() => setIsMobileMenuOpen(false)} className="block text-fg/90 py-2">Sign in</Link>}
            <div className="flex items-center justify-between py-2">
              <span className="text-fg/90">Theme</span>
              <ThemeToggle variant="inline" />
            </div>
            {!me && (
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false)
                  setIsChoiceOpen(true)
                }}
                className="w-full mt-2 py-3 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white text-sm font-medium"
              >
                Sign up
              </button>
            )}
          </div>
        )}
      </nav>

      <ChoiceModal isOpen={isChoiceOpen} onClose={() => setIsChoiceOpen(false)} />
    </>
  )
}

export default Navbar
