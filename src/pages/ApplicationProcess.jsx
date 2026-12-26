import { Link } from 'react-router-dom'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import ApplyTop from '../assets/Applytop.webp'
import ApplyBottom from '../assets/Applybottom.webp'
import { usePageSeo } from '../hooks/usePageSeo'
import { PUBLIC_ROUTES_SEO } from '../config/seo'

function ApplicationProcess() {
  usePageSeo(PUBLIC_ROUTES_SEO['/application-process'])

  const stages = [
    {
      number: '01',
      title: 'Program Fit Check',
      time: '2–3 Days',
      detail: 'Our team reviews your submitted details to confirm alignment with the role, program, or requirement you applied for.',
    },
    {
      number: '02',
      title: 'Internal Review',
      time: '7 Days',
      detail: 'Shortlisted profiles and partner requests go through verification, skill matching, and internal coordination.',
    },
    {
      number: '03',
      title: 'Result Announcement',
      time: '14 Days',
      detail: 'You receive a clear update on your application status and next steps via email or WhatsApp.',
    },
  ]

  return (
    <div className="min-h-screen bg-surface text-fg">
      <Navbar />

      <main className="pt-[108px] md:pt-[112px]">
        <div className="w-full">
          <img
            src={ApplyTop}
            alt="YZI Works applications open banner"
            className="w-full h-auto object-cover"
          />
        </div>

        <section className="py-20 px-6 max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h1 className="text-4xl md:text-5xl font-bold mb-4">
              Application <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-pink-500">Process</span>
            </h1>
            <p className="text-fg/65 text-lg max-w-2xl mx-auto">
              Simple steps. Transparent process. Built for trust. Every talent profile and business requirement follows the same clear three-stage review timeline.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
            {stages.map((stage, index) => (
              <div
                key={stage.number}
                className="relative bg-card border border-fg/10 rounded-2xl p-8 text-center hover:border-orange-500/50 transition-all duration-300"
              >
                <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-gradient-to-r from-orange-500 to-pink-500 flex items-center justify-center text-2xl font-bold text-white">
                  {stage.number}
                </div>
                <h2 className="text-xl font-semibold mb-2">{stage.title}</h2>
                <p className="text-accent-orange-fg font-medium mb-3">{stage.time}</p>
                <p className="text-sm leading-relaxed text-fg/65">{stage.detail}</p>

                {index < stages.length - 1 && (
                  <div className="hidden md:block absolute top-1/2 -right-4 w-8 h-0.5 bg-gradient-to-r from-orange-500 to-pink-500" aria-hidden="true"></div>
                )}
              </div>
            ))}
          </div>

          <p className="text-center text-fg/55 mt-12 text-sm">
            Timeline starts from the date of your application.
          </p>

          <div className="mt-12 flex flex-wrap items-center justify-center gap-4">
            <Link
              to="/work"
              className="px-7 py-3 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white text-sm font-semibold hover:brightness-110 transition"
            >
              Browse Opportunities
            </Link>
            <Link
              to="/meet-sera"
              className="px-7 py-3 rounded-full border border-fg/20 text-fg text-sm font-semibold hover:bg-fg/10 transition"
            >
              Prepare with AI Sera
            </Link>
            <Link
              to="/business"
              className="px-7 py-3 rounded-full border border-fg/20 text-fg text-sm font-semibold hover:bg-fg/10 transition"
            >
              Hire Talent
            </Link>
          </div>
        </section>

        <div className="w-full">
          <img
            src={ApplyBottom}
            alt="Overview of YZI Works application review milestones"
            className="w-full h-auto object-cover"
          />
        </div>
      </main>

      <Footer />
    </div>
  )
}

export default ApplicationProcess
