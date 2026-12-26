import { useSearchParams } from 'react-router-dom'
import MpShell from '../components/marketplace/MpShell'
import WorkList from '../components/marketplace/WorkList'
import { usePageSeo } from '../hooks/usePageSeo'
import { PUBLIC_ROUTES_SEO } from '../config/seo'

// Find Work (spec 0016, 0019): two tabs, "On YZI Works" and "Around the Web" (/work?feed=web), newest first, with the same filters.
export default function Jobs() {
  const [params, setParams] = useSearchParams()
  usePageSeo(PUBLIC_ROUTES_SEO['/work'])
  return (
    <MpShell>
      <section className="relative motion-safe:animate-rise">
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[70%] -translate-x-1/2 rounded-full bg-gradient-to-r from-yzi-orange/20 via-yzi-pink/15 to-yzi-blue/15 blur-3xl" />
        <div className="relative">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
            Find work that{' '}
            <span className="bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple bg-clip-text text-transparent">fits you</span>
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-fg/60">
            Real opportunities on YZI Works and from across the web, newest first. Prepare for any interview with Sera, save it for later, or apply when you are ready.
          </p>
        </div>
      </section>
      <WorkList params={params} setParams={setParams} />
    </MpShell>
  )
}
