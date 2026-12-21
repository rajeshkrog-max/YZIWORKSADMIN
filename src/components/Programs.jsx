import { Link } from 'react-router-dom'

// What the platform does today, for the two kinds of visitor. Each card ends in the real sign up.
const TALENT = [
  'Find real opportunities from verified businesses',
  'Get matched by skills, city and availability',
  'Apply in one step and follow every application',
  'Meet AI Sera: résumé review, matching offers and a quick interview session',
]
const EMPLOYERS = [
  'Send a requirement and we shortlist for you',
  'Find people matched to what you need',
  'Track every requirement and placement in one place',
  'Check how ready your hiring is with a quick AI check',
]

function Programs() {
  return (
    <section className="py-24 bg-yzi-black relative">
      <div className="max-w-6xl mx-auto px-6">

        {/* Section Title */}
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-5xl font-bold mb-4">
            One Platform. Two Ways to Use It.
          </h2>
          <p className="text-yzi-muted text-lg max-w-2xl mx-auto">
            Whether you are looking for opportunities or looking for people, YZI Works is built for you.
          </p>
        </div>

        {/* Two Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

          {/* Talent Card */}
          <div className="bg-yzi-card border border-fg/10 rounded-3xl p-8 hover:border-yzi-orange/50 transition-all duration-300 flex flex-col">
            <div className="inline-block self-start px-4 py-1.5 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white text-sm font-medium mb-6">
              For Talent
            </div>

            <h3 className="text-2xl md:text-3xl font-bold mb-3">
              Find better opportunities
            </h3>

            <p className="text-yzi-muted mb-8 leading-relaxed">
              Students, freshers, interns, professionals, freelancers, gig and contract workers: one profile gets you matched.
            </p>

            <ul className="space-y-3 mb-8 text-sm">
              {TALENT.map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1.5 h-1.5 shrink-0 rounded-full bg-yzi-orange"></span>
                  {t}
                </li>
              ))}
            </ul>

            <Link
              to="/signin?new=1&next=%2Fprofile"
              className="mt-auto block w-full py-3.5 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white text-center font-semibold hover:scale-[1.02] transition-transform"
            >
              Create your profile
            </Link>
          </div>

          {/* Employer Card */}
          <div className="bg-yzi-card border border-fg/10 rounded-3xl p-8 hover:border-yzi-purple/50 transition-all duration-300 flex flex-col">
            <div className="inline-block self-start px-4 py-1.5 rounded-full bg-gradient-to-r from-yzi-purple to-yzi-blue text-white text-sm font-medium mb-6">
              For Employers
            </div>

            <h3 className="text-2xl md:text-3xl font-bold mb-3">
              Find the right people
            </h3>

            <p className="text-yzi-muted mb-8 leading-relaxed">
              Businesses, startups, MSMEs, service providers and vendors: tell us who you need and we find, check and send you good candidates.
            </p>

            <ul className="space-y-3 mb-8 text-sm">
              {EMPLOYERS.map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1.5 w-1.5 h-1.5 shrink-0 rounded-full bg-yzi-purple"></span>
                  {t}
                </li>
              ))}
            </ul>

            <Link
              to="/business"
              className="mt-auto block w-full py-3.5 rounded-full bg-gradient-to-r from-yzi-purple to-yzi-blue text-white text-center font-semibold hover:scale-[1.02] transition-transform"
            >
              Add your business
            </Link>
          </div>

        </div>
      </div>
    </section>
  )
}

export default Programs
