import { Link } from 'react-router-dom'
import Footer from '../components/Footer'
import FloatingThemeToggle from '../theme/FloatingThemeToggle'
import BackLink from '../components/BackLink'
import { usePageSeo } from '../hooks/usePageSeo'
import { PUBLIC_ROUTES_SEO } from '../config/seo'

const UPDATED = '26 December 2026'
const CONTACT_EMAIL = 'support@yziworks.com'
const DATA_EMAIL = 'data@yziworks.com'

// The Terms and the Refund Policy cover the whole platform (talent, businesses and Meet AI Sera, 22 Dec 2026).
// The Sera parts describe what the backend actually does (one interview per email, one free restart, report retry).
const PAGES = {
  terms: {
    title: 'Terms of Use',
    sections: [
      {
        heading: 'Who we are',
        body: [
          'yziworks.com (YZI Works) is run by YZI Productions Private Limited (Young Zone India). These terms apply to everyone who uses the website and the platform: people looking for work, businesses looking for people, our recruitment team, and Meet AI Sera, our AI interview and matching tool. By using YZI Works you agree to these terms.',
        ],
      },
      {
        heading: 'What YZI Works offers',
        body: [
          'YZI Works is a work marketplace. People can browse opportunities, create a profile, apply and follow their applications. Businesses can send requirements and find people, and our team checks, shortlists and coordinates on their behalf.',
          'We do not promise any job, hire or number of applicants. Opportunities are posted by or on behalf of businesses, and the hiring decision is always theirs.',
        ],
      },
      {
        heading: 'What Meet AI Sera is',
        body: [
          'Meet AI Sera is an AI-led resume review, matching offers and a quick interview session with AI voice interviewers. You upload one PDF resume, pick one of three offers built from it, and take three short voice rounds. At the end you get an on-screen report and a PDF.',
          'It is guidance, not a job offer or a guarantee of any result. The report is written by AI from what you said and can contain mistakes. If an employer assigns an interview session to you, whether you take it is your decision.',
        ],
      },
      {
        heading: 'Your account',
        body: [
          'You sign in with Google, or with your WhatsApp number and an email you type in. Use an email you own and details that are true. Each email gets one Meet AI Sera interview. A paid interview or a student seat is for the person who signed in and cannot be transferred.',
        ],
      },
      {
        heading: 'For businesses',
        body: [
          'Our team checks every business before it can send requirements. Give true details about your business and about the people you need, and use what we share about candidates only for the hiring it was shared for. We may pause or remove a business that breaks these terms.',
        ],
      },
      {
        heading: 'Price and payment',
        body: [
          'A New User Meet AI Sera interview costs ₹249 (inclusive of taxes, if any), paid once through Razorpay before the interview starts. Student interviews use a code from your campus and are not charged. We never see or store your card or UPI details.',
        ],
      },
      {
        heading: 'Your data',
        body: [
          'We keep your name, email, phone number, resume, the transcript of your interview and your report so we can run the interview and show you the report. Your resume and answers are processed by our service providers (AI services for analysis, Vapi for the voice call, Cloudflare for storage, Razorpay for payment). We do not sell your data.',
          `To have your data deleted, write to ${DATA_EMAIL}.`,
        ],
      },
      {
        // Spec 0008 AC-9: matches the consent texts and PROFILE_CONSENT_VERSION in consentText.js. The consent
        // wording itself is unchanged on 22 Dec 2026; only this explanation says "recruitment team" instead of "HR team".
        heading: 'Your profile on YZI Works (version 2026-11-30)',
        body: [
          'To apply for work on YZI Works you create a profile: your name, date of birth, PIN code, city and state, the kinds of work you want, how you want to work, your availability, your skills, and if you choose, expected pay, a short description and a PDF resume.',
          'When you tick "YZI may use my profile to match me with work", we use your profile to show you opportunities that fit, to send your applications to our recruitment team, and to let our team match you with work. Our recruitment team sees your profile and resume only for opportunities you apply to, and every time they open your resume it is recorded.',
          'When you tick "YZI may share my profile with employers it matches me with", we may share your profile (not your email, phone number or date of birth) with an employer we match you with. This is optional.',
          `You can turn either off at any time in My profile, under Privacy. Turning off the first one takes you out of matching straight away and stops our recruitment team seeing your profile and resume; your past applications stay on record. To have your data deleted, write to ${DATA_EMAIL}.`,
          'You must be 18 or over to create a profile.',
        ],
      },
      {
        heading: 'Fair use',
        body: [
          "Please don't try to get around the one-interview-per-email rule, the payment or the seat limits, upload someone else's resume, post false requirements, or interfere with the service. We may refuse or end a session, or remove an account, that breaks these terms.",
        ],
      },
      {
        heading: 'Liability',
        body: [
          'We work to keep the service available but cannot promise it will never fail. If an interview fails because of us, our Refund Policy applies. Beyond that, to the extent the law allows, our liability is limited to the amount you paid us for the service concerned.',
        ],
      },
      {
        heading: 'Location data sources',
        body: [
          'PIN code and town reference data used in location pickers are sourced from the Department of Posts (All India Pincode Directory) and the Local Government Directory (Ministry of Panchayati Raj), Government of India.',
        ],
      },
      {
        heading: 'Changes and law',
        body: [
          'We may update these terms; the date at the top shows the latest version. These terms are governed by the laws of India.',
        ],
      },
    ],
  },
  refund: {
    title: 'Refund Policy',
    sections: [
      {
        heading: 'If something goes wrong on our side',
        body: [
          'Paid twice, or paid and your session never started: we refund the extra or unused payment in full. If you paid but the page did not confirm it, sign in again with the same email. We will find your payment, and you will not be asked to pay again.',
          'The call dropped before your offers appeared: you get one free restart, without paying again. If the restart also fails because of us, we refund in full.',
          'Your session finished but no report was produced (we retry once automatically): we refund in full, or we offer you a new session, whichever you prefer.',
        ],
      },
      {
        heading: 'When we do not refund',
        body: [
          'Once a session has taken place and the report has been produced, the fee is not refundable, including when you ended the call early yourself or did not answer the questions. Student sessions are free, so there is nothing to refund.',
        ],
      },
      {
        heading: 'How to ask for a refund',
        body: [
          `Write to ${CONTACT_EMAIL}, or use Contact Us at the bottom of this page, within 7 days of the payment. Include the email you signed in with and the Razorpay payment ID if you have it. We reply within 3 working days.`,
          'Approved refunds go back to the original payment method through Razorpay. Banks usually take 5 to 7 working days to show the money in your account.',
        ],
      },
    ],
  },
}

function Policies({ page }) {
  usePageSeo(PUBLIC_ROUTES_SEO[page === 'terms' ? '/terms' : '/refund-policy'])
  const { title, sections } = PAGES[page]
  return (
    <div className="min-h-screen bg-surface text-fg">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-16 pb-20">
        <BackLink to="/" label="yziworks.com" className="text-sm text-fg/60 hover:text-fg" />
        <h1 className="mt-6 text-3xl sm:text-4xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-fg/50">Last updated {UPDATED}</p>
        <p className="mt-1 text-sm text-fg/50">
          See also{' '}
          {page === 'terms' ? (
            <Link to="/refund-policy" className="underline underline-offset-2 hover:text-fg">Refund Policy</Link>
          ) : (
            <Link to="/terms" className="underline underline-offset-2 hover:text-fg">Terms of Use</Link>
          )}
        </p>
        {sections.map((section) => (
          <section key={section.heading} className="mt-10">
            <h2 className="text-xl font-semibold">{section.heading}</h2>
            {section.body.map((text) => (
              <p key={text} className="mt-3 text-[15px] leading-relaxed text-fg/75">{text}</p>
            ))}
          </section>
        ))}
        <p className="mt-10 text-[15px] text-fg/75">
          Questions: <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-2 hover:text-fg">{CONTACT_EMAIL}</a>
        </p>
        {page === 'terms' && (
          <p className="mt-2 text-[15px] text-fg/75">
            Data deletion requests: <a href={`mailto:${DATA_EMAIL}`} className="underline underline-offset-2 hover:text-fg">{DATA_EMAIL}</a>
          </p>
        )}
      </main>
      <Footer />
      <FloatingThemeToggle />
    </div>
  )
}

export default Policies
