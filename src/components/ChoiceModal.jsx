import { Link } from 'react-router-dom'

// "Sign up" from the site header: one choice, then the real sign up for that kind of account.
function ChoiceModal({ isOpen, onClose }) {
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-md bg-yzi-card border border-fg/10 rounded-3xl p-8 text-center shadow-2xl">

        {/* Close button */}
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-fg/10 hover:bg-fg/20 flex items-center justify-center text-fg"
        >
          ✕
        </button>

        <h2 className="text-2xl font-bold mb-2">How do you want to join?</h2>
        <p className="text-yzi-muted text-sm mb-8">
          Select the option that best describes you
        </p>

        <div className="space-y-4">
          <Link
            to="/signin?new=1&next=%2Fprofile"
            onClick={onClose}
            className="block w-full p-5 rounded-2xl border border-fg/10 bg-pure/40 hover:border-yzi-orange/50 hover:bg-yzi-orange/5 transition-all text-left"
          >
            <div className="font-semibold text-lg mb-1">Join as Talent</div>
            <div className="text-sm text-yzi-muted">
              Student, fresher, professional, freelancer, gig or contract worker
            </div>
          </Link>

          <Link
            to="/business"
            onClick={onClose}
            className="block w-full p-5 rounded-2xl border border-fg/10 bg-pure/40 hover:border-yzi-purple/50 hover:bg-yzi-purple/5 transition-all text-left"
          >
            <div className="font-semibold text-lg mb-1">Join as Employer</div>
            <div className="text-sm text-yzi-muted">
              Local business, startup, MSME, company, vendor
            </div>
          </Link>
        </div>
      </div>
    </div>
  )
}

export default ChoiceModal
