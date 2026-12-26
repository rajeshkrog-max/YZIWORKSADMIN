import Navbar from '../Navbar'
import Footer from '../Footer'
import { signOut } from '../../services/marketplaceAuthService'

/** The frame of every marketplace page: the site's fixed Navbar, the page, the footer. */
export default function MpShell({ children, wide = false }) {
  const doSignOut = async () => {
    await signOut()
    // A full load, not a router move: a signed in only page (Dashboard, Profile, Recruitment) would otherwise send the
    // now signed out person to the sign in page first, and the reload also drops personal data held in memory.
    window.location.assign('/work')
  }

  return (
    <div className="min-h-screen bg-surface text-fg flex flex-col">
      <Navbar onSignOut={doSignOut} keepReturnTo />
      <main className={`mx-auto w-full flex-1 px-5 pb-24 pt-[calc(2.75rem+4rem+2.5rem)] md:pt-[calc(3rem+4rem+3rem)] ${wide ? 'max-w-7xl' : 'max-w-6xl'}`}>
        {children}
      </main>
      <Footer />
    </div>
  )
}
