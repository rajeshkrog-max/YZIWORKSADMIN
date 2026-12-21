// Sends the website's internal notification emails (contact form, Early Builder and Early Partner
// applications) to the YZI team. MSG91 is the provider. Resend stays as a switch-off path: it is
// used only while MSG91_EMAIL_TEMPLATE_ID is not set, so a deploy can never leave the forms without a sender.

const MSG91_EMAIL_URL = 'https://control.msg91.com/api/v5/email/send'
const RESEND_URL = 'https://api.resend.com/emails'

export const DEFAULT_RECIPIENT = 'support@yziworks.com'
// The Contact Us popup goes to its own inbox (22 Dec 2026). CONTACT_EMAIL_TO in the server .env overrides it.
export const CONTACT_RECIPIENT = 'contact@yziworks.com'
export const DEFAULT_MSG91_SENDER = 'no-reply@mail.yziworks.com'
export const DEFAULT_MSG91_DOMAIN = 'mail.yziworks.com'

export function emailProvider(env) {
  if (env.MSG91_AUTH_KEY && env.MSG91_EMAIL_TEMPLATE_ID) return 'msg91'
  if (env.RESEND_API_KEY) return 'resend'
  return null
}

async function sendWithMsg91({ to, subject, heading, html, replyTo, env, fetchImpl }) {
  const body = {
    recipients: [
      {
        to: [{ email: to, name: 'YZI Works team' }],
        // The template is: subject "YZI Works: ##subject##", an orange ##heading##, then ##body_html##.
        variables: { subject, heading: heading || subject, body_html: html }
      }
    ],
    from: { email: env.MSG91_EMAIL_FROM || DEFAULT_MSG91_SENDER },
    domain: env.MSG91_EMAIL_DOMAIN || DEFAULT_MSG91_DOMAIN,
    template_id: env.MSG91_EMAIL_TEMPLATE_ID
  }
  if (replyTo) body.reply_to = [{ email: replyTo }]

  const response = await fetchImpl(env.MSG91_EMAIL_URL || MSG91_EMAIL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authkey: env.MSG91_AUTH_KEY },
    body: JSON.stringify(body)
  })
  const data = await response.json().catch(() => ({}))
  // MSG91 answers 200 with hasError: true for some failures, so the body decides.
  if (!response.ok || data.hasError === true || data.status === 'fail') {
    return { ok: false, provider: 'msg91', error: data.message || data.errors || `HTTP ${response.status}` }
  }
  return { ok: true, provider: 'msg91', id: data.data?.unique_id || null }
}

async function sendWithResend({ to, subject, html, replyTo, env, fetchImpl }) {
  const payload = {
    from: env.RESEND_FROM_EMAIL || 'YZI Works <onboarding@resend.dev>',
    to: [to],
    subject,
    html
  }
  if (replyTo) payload.reply_to = replyTo

  const response = await fetchImpl(RESEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) return { ok: false, provider: 'resend', error: data.message || data.error || `HTTP ${response.status}` }
  return { ok: true, provider: 'resend', id: data.id || null }
}

// The caller passes env (this module reads no environment itself).
// Returns { ok, provider, id } or { ok: false, provider, error }. Never throws for a provider answer.
export async function sendInternalEmail({
  subject,
  heading,
  html,
  replyTo,
  to = DEFAULT_RECIPIENT,
  env,
  fetchImpl = fetch
}) {
  const provider = emailProvider(env)
  if (!provider) return { ok: false, provider: null, error: 'No email provider is configured' }
  const args = { to, subject, heading, html, replyTo, env, fetchImpl }
  return provider === 'msg91' ? sendWithMsg91(args) : sendWithResend(args)
}
