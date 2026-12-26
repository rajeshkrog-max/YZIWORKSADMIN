import { Link } from 'react-router-dom'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import { usePageSeo } from '../hooks/usePageSeo'
import { privatePageSeo } from '../config/seo'

const NOT_FOUND_SEO = { ...privatePageSeo('Page not found', '/'), canonical: null }

/** Any address the site does not know (spec 0010 AC-8): the site bar, a plain message, and ways back. */
export default function NotFound() {
  usePageSeo(NOT_FOUND_SEO)
  return (
    <div className="min-h-screen bg-surface text-fg flex flex-col">
      <Navbar />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 pb-24 pt-[calc(2.75rem+4rem+4rem)] text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.25em] text-accent-orange-fg">404</p>
        <h1 className="mt-4 text-4xl font-bold md:text-5xl">Page not found</h1>
        <p className="mt-4 max-w-md text-fg/65">This address does not lead anywhere on YZI Works. It may be mistyped, or the page has moved.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/" className="rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink px-6 py-2.5 text-sm font-semibold text-white transition hover:brightness-110">
            Go to the home page
          </Link>
          <Link to="/work" className="rounded-full border border-fg/15 px-6 py-2.5 text-sm text-fg/85 transition hover:border-fg/35">
            Find work
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  )
}
