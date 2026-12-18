import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import Logo from '../Logo'
import Footer from '../Footer'
import ThemeToggle from '../../theme/ThemeToggle'
import { signOut } from '../../services/marketplaceAuthService'
import { useMe } from './useMe'
import Icon from './icons'
import AccountMenu from './AccountMenu'
import { isBusinessOnly } from './menuRules'

// The same link treatment as the site's Navbar: a thin orange→blue underline that grows from the centre,
// and stays on for the current page.
const UNDERLINE = [
  'relative rounded-sm py-1 transition-colors duration-200 hover:text-fg focus-visible:text-fg focus-visible:outline-none',
  "after:content-[''] after:absolute after:left-0 after:right-0 after:-bottom-1 after:h-[2px] after:rounded-full",
  'after:bg-gradient-to-r after:from-yzi-orange after:to-yzi-blue after:origin-center after:transition-transform after:duration-200 motion-reduce:after:transition-none',
  'after:shadow-[0_0_8px_rgba(255,94,0,0.85),0_0_16px_rgba(59,130,246,0.75)] light:after:shadow-[0_0_5px_rgba(255,94,0,0.35),0_0_9px_rgba(59,130,246,0.3)]',
].join(' ')
const LINK = ({ isActive }) =>
  `${UNDERLINE} ${isActive ? 'text-fg font-medium after:scale-x-100' : 'text-fg/70 after:scale-x-0 hover:after:scale-x-100 focus-visible:after:scale-x-100'}`

function useLinks(me) {
  const workMenus = !isBusinessOnly(me)
  return [
    ...(workMenus ? [['/jobs', 'Find Work']] : []),
    ['/business', 'For Businesses'],
    ['/meet-sera', 'Meet Ai Sera'],
    ['/about', 'About Us'],
    ...(me && workMenus ? [['/my-work', 'My Work']] : []),
    ...(me?.roles?.hr ? [['/hr/jobs', 'HR workspace']] : []),
  ]
}

/** The frame of every marketplace page: a fixed header like the site's Navbar, the page, the footer. */
export default function MpShell({ children, wide = false }) {
  const { me } = useMe()
  const location = useLocation()
  const [menu, setMenu] = useState(false)
  const links = useLinks(me)
  const next = encodeURIComponent(location.pathname + location.search)
  const onSignIn = location.pathname === '/signin'

  const doSignOut = async () => {
    await signOut()
    // A full load, not a router move: a signed in only page (My Work, Profile, HR) would otherwise send the
    // now signed out person to the sign in page first, and the reload also drops personal data held in memory.
    window.location.assign('/jobs')
  }

  return (
    <div className="min-h-screen bg-surface text-fg flex flex-col">
      <header className="fixed top-11 md:top-12 left-0 z-[60] w-full border-b border-fg/10 bg-pure/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-5">
          <Link to="/" aria-label="YZI Works home" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60">
            <Logo className="h-10 md:h-11" />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-7 text-sm md:flex">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} className={({ isActive }) => LINK({ isActive: isActive || (to.startsWith('/hr') && location.pathname.startsWith('/hr')) })}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <ThemeToggle variant="compact" />
            {me ? (
              <AccountMenu me={me} onSignOut={doSignOut} />
            ) : (
              !onSignIn && (
                <Link
                  to={`/signin?next=${next}`}
                  className="hidden rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink px-5 py-2 text-sm font-semibold text-white transition hover:brightness-110 sm:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yzi-orange/60"
                >
                  Sign in
                </Link>
              )
            )}
            <button
              type="button"
              onClick={() => setMenu((v) => !v)}
              aria-expanded={menu}
              aria-label="Menu"
              className="grid h-9 w-9 place-items-center rounded-full text-fg/80 hover:bg-fg/[0.06] md:hidden"
            >
              <Icon name={menu ? 'x' : 'grid'} className="h-5 w-5" />
            </button>
          </div>
        </div>
        {menu && (
          <nav aria-label="Main" className="space-y-1 border-t border-fg/10 bg-pure/95 px-5 py-4 md:hidden">
            {links.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMenu(false)}
                className={({ isActive }) => `block rounded-xl px-3 py-2.5 text-[15px] ${isActive ? 'bg-fg/[0.06] font-medium text-fg' : 'text-fg/80'}`}
              >
                {label}
              </NavLink>
            ))}
            {!me && !onSignIn && (
              <Link to={`/signin?next=${next}`} onClick={() => setMenu(false)} className="mt-3 block rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink py-3 text-center text-sm font-semibold text-white">
                Sign in
              </Link>
            )}
          </nav>
        )}
      </header>
      <main className={`mx-auto w-full flex-1 px-5 pb-24 pt-[calc(2.75rem+4rem+2.5rem)] md:pt-[calc(3rem+4rem+3rem)] ${wide ? 'max-w-7xl' : 'max-w-6xl'}`}>
        {children}
      </main>
      <Footer />
    </div>
  )
}
