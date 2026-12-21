import { Link } from 'react-router-dom'
import { useMe } from './marketplace/useMe'
import { isBusinessOnly } from './marketplace/menuRules'

// Home page call to action. It used to open the Early Builders and Early Partners application forms; since
// 22 Dec 2026 it sends people to the real sign up for talent and for employers (the form files stay in the repo).
function Hero() {
  const { me } = useMe()
  const showTalent = !isBusinessOnly(me)

  return (
    <section className="relative py-24 md:py-32 bg-yzi-black overflow-hidden">
      <div className="absolute top-1/2 left-1/4 w-72 h-72 bg-yzi-orange/15 rounded-full blur-[100px]"></div>
      <div className="absolute bottom-1/4 right-1/4 w-72 h-72 bg-yzi-purple/15 rounded-full blur-[100px]"></div>

      <div className="relative z-10 max-w-4xl mx-auto px-6 text-center">
        <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold leading-tight mb-6">
          BE PART OF<br />
          <span className="bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple bg-clip-text text-transparent">
            WHAT’S NEXT.
          </span>
        </h1>

        <p className="text-base md:text-lg text-yzi-muted max-w-xl mx-auto mb-10 leading-relaxed">
          Looking for work or looking for people? Create your free profile in a minute and let YZI Works do the matching.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          {showTalent && (
            <Link
              to="/signin?new=1&next=%2Fprofile"
              className="px-8 py-3.5 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white font-semibold hover:scale-105 transition-transform duration-300"
            >
              Join as Talent
            </Link>
          )}
          <Link
            to="/business"
            className="px-8 py-3.5 rounded-full border border-fg/20 text-fg font-semibold hover:bg-fg/10 transition-colors duration-300"
          >
            Join as Employer
          </Link>
        </div>
      </div>
    </section>
  )
}

export default Hero
