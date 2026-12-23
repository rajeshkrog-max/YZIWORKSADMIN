// The footer's contact form (spec 0020). Loaded only when the modal opens, so the field rules (Zod) are not
// part of every page's first download.
import { useState } from 'react'
import FieldError from './forms/FieldError'
import { phoneInput, useFieldForm } from './forms/useFieldForm'
import { contactForm } from '../../netlify/lib/fields/forms.js'

export default function ContactModal({ onClose }) {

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
  // Spec 0020: the same field rules as the server, each message next to its field.
  const fv = useFieldForm(contactForm)

  const handleChange = (e) => {
    const { name } = e.target
    const value = name === 'phone' ? phoneInput(e.target.value) : e.target.value

    setForm(prev => ({
      ...prev,
      [name]: value
    }))
    fv.change(name, value)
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

    if (!fv.checkAll(form)) {
      setStatusMessage('')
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
      } else if (data.field && data.error) {
        fv.set(data.field, data.error)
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

  // Closing unmounts this component, so the next open starts with an empty form.
  const closeContactModal = onClose

  return (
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
                    onBlur={fv.blur('name', form)}
                    {...fv.props('name')}
                    autoComplete="name"
                    placeholder="Your full name"
                    maxLength="120"
                    className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                    required
                  />
                  <FieldError fv={fv} name="name" />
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
                    onBlur={fv.blur('email', form)}
                    {...fv.props('email')}
                    autoComplete="email"
                    inputMode="email"
                    placeholder="you@example.com"
                    maxLength="254"
                    className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                    required
                  />
                  <FieldError fv={fv} name="email" />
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
                    onBlur={fv.blur('phone', form)}
                    {...fv.props('phone')}
                    autoComplete="tel"
                    inputMode="numeric"
                    placeholder="10-digit number"
                    className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                    required
                  />
                  <FieldError fv={fv} name="phone" />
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
                    onBlur={fv.blur('subject', form)}
                    {...fv.props('subject')}
                    autoComplete="off"
                    placeholder="How can we help?"
                    maxLength="150"
                    className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500"
                    required
                  />
                  <FieldError fv={fv} name="subject" />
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
                    onBlur={fv.blur('message', form)}
                    {...fv.props('message')}
                    rows="5"
                    maxLength="2000"
                    placeholder="Tell us how we can help..."
                    className="w-full bg-pure/40 border border-fg/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-500 resize-none"
                    required
                  />
                  <FieldError fv={fv} name="message" />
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
  )
}
