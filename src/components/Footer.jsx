import { useState } from 'react'
import Logo from './Logo'
import partnerLogo from '../assets/partner1.png'

const FacebookIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5 3.66 9.16 8.44 9.94v-7.03H7.9v-2.9h2.54V9.85c0-2.5 1.49-3.89 3.77-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.44 2.9h-2.34V22c4.78-.78 8.44-4.94 8.44-9.94Z" />
  </svg>
)

const InstagramIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    {...props}
  >
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
  </svg>
)

const WhatsAppIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.85.5 3.58 1.36 5.07L2 22l5.19-1.44a9.87 9.87 0 0 0 4.85 1.27h.01c5.46 0 9.91-4.45 9.91-9.92S17.5 2 12.04 2Zm0 18.13c-1.53 0-3-.4-4.28-1.16l-.31-.18-3.08.86.82-3-.2-.32a8.06 8.06 0 0 1-1.24-4.32c0-4.47 3.64-8.11 8.29-8.11 2.21 0 4.29.87 5.86 2.44a8.22 8.22 0 0 1 2.43 5.83c0 4.47-3.64 8-8.29 8Zm4.54-6.06c-.25-.12-1.47-.72-1.7-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.78.97-.15.16-.29.18-.54.06-.25-.12-1.04-.38-1.99-1.22-.73-.65-1.23-1.46-1.37-1.7-.15-.25-.02-.38.1-.5.11-.11.25-.29.37-.43a1.6 1.6 0 0 0 .25-.4.45.45 0 0 0-.02-.44c-.06-.12-.55-1.34-.76-1.83-.2-.48-.4-.42-.55-.42h-.47c-.16 0-.42.06-.64.3-.22.24-.85.83-.85 2.03s.87 2.36.99 2.52c.12.16 1.7 2.6 4.13 3.64.58.25 1.03.4 1.38.51.58.18 1.11.16 1.53.1.47-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.16-.48-.28Z" />
  </svg>
)

const LinkedInIcon = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M6.94 5.01a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM3 8.98h3.9V21H3V8.98Zm7.02 0H13.8v1.64h.05c.53-.99 1.82-2.03 3.75-2.03 4.01 0 4.75 2.56 4.75 5.89V21h-3.9v-5.94c0-1.42-.03-3.24-2.02-3.24-2.02 0-2.33 1.53-2.33 3.13V21h-3.9V8.98Z" />
  </svg>
)

const socials = [
  {
    icon: FacebookIcon,
    label: 'Facebook',
    href: 'https://www.facebook.com/youngzoneindia'
  },
  {
    icon: InstagramIcon,
    label: 'Instagram',
    href: 'https://www.instagram.com/yziworks'
  },
  {
    icon: WhatsAppIcon,
    label: 'WhatsApp',
    href: 'https://wa.me/c/919011256256'
  },
  {
    icon: LinkedInIcon,
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/in/yziworks'
  }
]

function Footer() {
  const [isContactOpen, setIsContactOpen] = useState(false)

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    subject: '',
    message: ''
  })

  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')

  const handleChange = (e) => {
    const { name, value } = e.target

    setForm(prev => ({
      ...prev,
      [name]: value
    }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    const name = form.name.trim()
    const email = form.email.trim()
    const phone = form.phone.trim()
    const subject = form.subject.trim()
    const message = form.message.trim()

    if (!name || !email || !phone || !subject || !message) {
      setStatusMessage('Please fill all fields')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatusMessage('Please enter a valid email address')
      return
    }

    if (!/^[6-9]\d{9}$/.test(phone)) {
      setStatusMessage('Please enter a valid 10-digit Indian phone number')
      return
    }

    setSending(true)
    setStatusMessage('')

    try {
      const response = await fetch('/.netlify/functions/send-contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name,
          email,
          phone,
          subject,
          message
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        setSent(true)
        setForm({
          name: '',
          email: '',
          phone: '',
          subject: '',
          message: ''
        })
      } else {
        setStatusMessage(data.error || 'Failed to send message. Please try again.')
      }
    } catch (err) {
      console.error('Contact form error:', err)
      setStatusMessage('Something went wrong. Please try again.')
    } finally {
      setSending(false)
    }
  }

  const closeContactModal = () => {
    setIsContactOpen(false)
    setSent(false)
    setStatusMessage('')

    setForm({
      name: '',
      email: '',
      phone: '',
      subject: '',
      message: ''
    })
  }

  return (
    <footer className="relative bg-surface pt-20 pb-10 overflow-hidden">
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-orange-500/60 to-transparent" />
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-gradient-to-r from-orange-500/10 via-pink-500/10 to-purple-500/10 blur-3xl rounded-full" />

      <div className="relative max-w-7xl mx-auto px-6">
        {isContactOpen && (
          <div className="fixed inset-0 z-[200] overflow-y-auto bg-black/80 backdrop-blur-sm">
            <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative w-full max-w-4xl bg-surface-2 border border-fg/10 rounded-3xl overflow-clip shadow-2xl">
              {/* Stays in view while the page scrolls on a short screen. The empty height keeps the layout as it was. */}
              <div className="sticky top-0 z-10 flex h-0 items-start justify-end">
                <button
                  type="button"
                  onClick={closeContactModal}
                  className="mt-4 mr-4 shrink-0 w-10 h-10 rounded-full bg-fg/10 hover:bg-fg/20 backdrop-blur-sm flex items-center justify-center text-fg"
                  aria-label="Close contact form"
                >
                  ✕
                </button>
              </div>

              {sent ? (
                <div className="py-24 px-8 text-center">
                  <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4 text-3xl">
                    ✓
                  </div>

                  <h3 className="text-2xl font-bold mb-2">Message Sent</h3>

                  <p className="text-fg/60 mb-6">
                    Thank you. Our team will get back to you soon.
                  </p>

                  <button
                    onClick={closeContactModal}
                    className="px-7 py-3 rounded-full bg-gradient-to-r from-orange-500 to-pink-500 text-white font-semibold hover:scale-[1.02] transition"
                  >
                    Close
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2">
                  <div className="p-8 md:p-10">
                    <h3 className="text-2xl font-bold mb-1">Contact Us</h3>
                    <p className="text-fg/50 text-sm mb-8">
                      We'll get back to you as soon as possible.
                    </p>

                    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                      <div>
                        <label htmlFor="contact-name" className="text-sm text-fg/60 mb-1.5 block">
                          Name
                        </label>

                        <input
                          id="contact-name"
                          name="name"
                          type="text"
                          value={form.name}
                          onChange={handleChange}
                          autoComplete="name"
                          placeholder="Your full name"
                          maxLength="100"
                          className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="contact-email" className="text-sm text-fg/60 mb-1.5 block">
                          Email Address
                        </label>

                        <input
                          id="contact-email"
                          name="email"
                          type="email"
                          value={form.email}
                          onChange={handleChange}
                          autoComplete="email"
                          inputMode="email"
                          placeholder="you@example.com"
                          maxLength="254"
                          className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="contact-phone" className="text-sm text-fg/60 mb-1.5 block">
                          Phone / WhatsApp
                        </label>

                        <input
                          id="contact-phone"
                          name="phone"
                          type="tel"
                          value={form.phone}
                          onChange={handleChange}
                          autoComplete="tel"
                          inputMode="numeric"
                          placeholder="10-digit number"
                          maxLength="10"
                          className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="contact-subject" className="text-sm text-fg/60 mb-1.5 block">
                          Subject
                        </label>

                        <input
                          id="contact-subject"
                          name="subject"
                          type="text"
                          value={form.subject}
                          onChange={handleChange}
                          autoComplete="off"
                          placeholder="How can we help?"
                          maxLength="150"
                          className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="contact-message" className="text-sm text-fg/60 mb-1.5 block">
                          Message
                        </label>

                        <textarea
                          id="contact-message"
                          name="message"
                          value={form.message}
                          onChange={handleChange}
                          rows="5"
                          maxLength="3000"
                          placeholder="Tell us how we can help..."
                          className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500 resize-none"
                          required
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={sending}
                        className="w-full py-3.5 rounded-full bg-gradient-to-r from-orange-500 to-pink-500 text-white font-semibold hover:scale-[1.02] transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {sending ? 'Sending...' : 'Send Message'}
                      </button>

                      {statusMessage && (
                        <p
                          className={`text-sm text-center mt-3 ${
                            statusMessage.includes('successfully')
                              ? 'text-green-400 light:text-green-700'
                              : 'text-red-400 light:text-red-600'
                          }`}
                        >
                          {statusMessage}
                        </p>
                      )}
                    </form>
                  </div>

                  <div className="hidden md:flex relative bg-gradient-to-br from-orange-500/20 via-pink-500/10 to-purple-500/20 items-center justify-center p-10">
                    <div className="text-center">
                      <h3 className="text-3xl font-bold mb-4 leading-tight">
                        We’re here
                        <br />
                        to help
                      </h3>

                      <p className="text-fg/60 text-sm max-w-xs mx-auto">
                        Have a question, partnership idea, or feedback? Reach out and our team will respond soon.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>
        )}

        <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-12 pb-12">
          <div className="flex flex-col items-center md:items-start gap-4 text-center md:text-left">
            {/* h-28 + my-2 = the old h-32 img with py-2: same 112px logo, same 128px footprint */}
            <Logo className="h-28 my-2" />

            <p className="text-fg/50 text-sm max-w-xl leading-relaxed">
              An AI-Powered Flexible &amp; Hyperlocal Workforce Platform by{' '}
              <a href="https://www.youngzoneindia.com" target="_blank" rel="noreferrer" className="font-semibold text-sky-500 underline underline-offset-2 hover:text-sky-400">Young Zone India</a>.
              We connect people seeking work with businesses requiring people across full-time, part-time, temporary, project-based, task-based and location-specific workforce requirements. Our platform combines recruitment support, candidate screening, document verification, requirement-based matching, human-supported coordination and SERA, our AI-powered workforce intelligence layer. We also support company-focused Hiring Intelligence &amp; institutional Career Intelligence discussions.
            </p>
          </div>

          <div className="flex flex-col items-center md:items-end gap-5">
            <button
              onClick={() => setIsContactOpen(true)}
              className="px-6 py-2.5 rounded-full border border-fg/20 text-sm text-fg hover:text-white font-medium hover:border-transparent hover:bg-gradient-to-r hover:from-orange-500 hover:via-pink-500 hover:to-purple-500 transition-all duration-300"
            >
              Contact Us
            </button>

            <div className="flex items-center gap-3">
              {socials.map(({ icon: Icon, label, href }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={label}
                  className="group w-10 h-10 rounded-full border border-fg/10 bg-fg/[0.03] flex items-center justify-center hover:border-transparent hover:bg-gradient-to-br hover:from-orange-500 hover:via-pink-500 hover:to-purple-500 transition-all duration-300"
                >
                  <Icon className="w-4.5 h-4.5 text-fg/60 group-hover:text-white transition-colors duration-300" />
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="w-full h-px bg-fg/10" />

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-8 text-center sm:text-left">
          <div className="max-w-xl sm:flex-1">
            <p className="text-fg/40 text-sm">
              © 2026 YZI Productions Private Limited. All rights reserved.
            </p>
            <p className="mt-1 text-xs text-fg/60 leading-relaxed">
              This site processes personal data under the Digital Personal Data Protection Act, 2023. Unauthorised extraction or copying of records is prohibited.
            </p>
          </div>

          <div className="flex items-center gap-2 text-fg/50 text-sm">
            <span>Made with</span>
            <span className="text-red-500">❤</span>
            <span>in India</span>
            <span className="text-fg/20">•</span>
            <span>Backed by</span>

            <span className="inline-flex items-center justify-center h-8 px-2 rounded-md bg-white ml-1">
              <img
                src={partnerLogo}
                alt="DPU FFIE"
                className="h-6 w-auto object-contain"
              />
            </span>
          </div>
        </div>
      </div>
    </footer>
  )
}

export default Footer
