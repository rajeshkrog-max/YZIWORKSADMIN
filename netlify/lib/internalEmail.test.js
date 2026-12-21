import test from 'node:test'
import assert from 'node:assert/strict'
import { emailProvider, sendInternalEmail } from './internalEmail.js'

const MSG91_ENV = { MSG91_AUTH_KEY: 'k', MSG91_EMAIL_TEMPLATE_ID: 'yzi_internal_notice' }

function fakeFetch(status, json, calls = []) {
  const impl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return { ok: status >= 200 && status < 300, status, json: async () => json }
  }
  impl.calls = calls
  return impl
}

test('picks MSG91 only when the template id is set, then Resend, else nothing', () => {
  assert.equal(emailProvider(MSG91_ENV), 'msg91')
  assert.equal(emailProvider({ ...MSG91_ENV, RESEND_API_KEY: 'r' }), 'msg91')
  assert.equal(emailProvider({ MSG91_AUTH_KEY: 'k', RESEND_API_KEY: 'r' }), 'resend')
  assert.equal(emailProvider({ RESEND_API_KEY: 'r' }), 'resend')
  assert.equal(emailProvider({}), null)
})

test('sends through MSG91 with the template, variables, reply-to and the verified domain', async () => {
  const f = fakeFetch(200, { status: 'success', hasError: false, data: { unique_id: 'abc' } })
  const result = await sendInternalEmail({
    subject: 'Contact Form: Hello',
    html: '<p>Hi</p>',
    replyTo: 'a@b.com',
    env: MSG91_ENV,
    fetchImpl: f
  })
  assert.deepEqual(result, { ok: true, provider: 'msg91', id: 'abc' })
  const [{ url, init, body }] = f.calls
  assert.match(url, /control\.msg91\.com\/api\/v5\/email\/send/)
  assert.equal(init.headers.authkey, 'k')
  assert.equal(body.template_id, 'yzi_internal_notice')
  assert.equal(body.domain, 'mail.yziworks.com')
  assert.equal(body.from.email, 'no-reply@mail.yziworks.com')
  assert.equal(body.recipients[0].to[0].email, 'support@yziworks.com')
  assert.deepEqual(body.recipients[0].variables, { subject: 'Contact Form: Hello', heading: 'Contact Form: Hello', body_html: '<p>Hi</p>' })
  assert.deepEqual(body.reply_to, [{ email: 'a@b.com' }])
})

test('omits reply_to when there is none', async () => {
  const f = fakeFetch(200, { status: 'success', hasError: false, data: {} })
  await sendInternalEmail({ subject: 's', html: 'h', env: MSG91_ENV, fetchImpl: f })
  assert.equal('reply_to' in f.calls[0].body, false)
})

test('treats a 200 with hasError as a failure', async () => {
  const f = fakeFetch(200, { status: 'fail', hasError: true, message: 'Template not approved' })
  const result = await sendInternalEmail({ subject: 's', html: 'h', env: MSG91_ENV, fetchImpl: f })
  assert.equal(result.ok, false)
  assert.equal(result.provider, 'msg91')
  assert.match(String(result.error), /Template not approved/)
})

test('treats a non 2xx answer as a failure', async () => {
  const f = fakeFetch(401, { message: 'bad key' })
  const result = await sendInternalEmail({ subject: 's', html: 'h', env: MSG91_ENV, fetchImpl: f })
  assert.equal(result.ok, false)
})

test('falls back to Resend while the MSG91 template id is not set', async () => {
  const f = fakeFetch(200, { id: 'r1' })
  const result = await sendInternalEmail({ subject: 's', html: 'h', replyTo: 'a@b.com', env: { RESEND_API_KEY: 'rk' }, fetchImpl: f })
  assert.deepEqual(result, { ok: true, provider: 'resend', id: 'r1' })
  assert.equal(f.calls[0].url, 'https://api.resend.com/emails')
  assert.equal(f.calls[0].body.reply_to, 'a@b.com')
  assert.deepEqual(f.calls[0].body.to, ['support@yziworks.com'])
})

test('reports a missing provider instead of throwing', async () => {
  const result = await sendInternalEmail({ subject: 's', html: 'h', env: {}, fetchImpl: fakeFetch(200, {}) })
  assert.equal(result.ok, false)
  assert.equal(result.provider, null)
})
