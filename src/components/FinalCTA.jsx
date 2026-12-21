import { Link } from 'react-router-dom'
import { useMe } from './marketplace/useMe'

// Closing call to action on Home. It used to open the Early Builders and Early Partners application forms;
// since 22 Dec 2026 it goes to the real sign up for talent and for employers.
function FinalCTA() {
  const { me } = useMe()

  // "Sign up" means nothing to someone who is already signed in.
  if (me) return null

  return (
    <section className="relative py-24 md:py-32 overflow-hidden">
      <div className="relative max-w-4xl mx-auto px-6 text-center">
        <h2 className="text-4xl md:text-6xl font-bold mb-6 leading-tight">
          Ready to
          <br />
          <span className="bg-gradient-to-r from-yzi-orange via-yzi-pink to-yzi-purple bg-clip-text text-transparent">
            Get Started?
          </span>
        </h2>

        <p className="text-yzi-muted text-lg md:text-xl max-w-2xl mx-auto mb-10">
          Create your profile to find better opportunities, or add your business to find the right people.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            to="/signin?new=1&next=%2Fprofile"
            className="px-10 py-4 rounded-full bg-gradient-to-r from-yzi-orange to-yzi-pink text-white font-semibold text-lg hover:scale-105 transition-transform duration-300"
          >
            Join as Talent
          </Link>
          <Link
            to="/business"
            className="px-10 py-4 rounded-full border border-fg/20 text-fg font-semibold text-lg hover:bg-fg/10 transition-colors duration-300"
          >
            Join as Employer
          </Link>
        </div>

        <p className="mt-8 text-sm text-yzi-muted">
          Every business is checked by the YZI Works team before it can send requirements.
        </p>
      </div>
    </section>
  )
}

export default FinalCTA
