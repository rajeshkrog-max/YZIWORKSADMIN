// Spec 0013 AC-1 to AC-3: can a typed email's domain receive mail? A fake resolver stands in for DNS.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkEmailDomain, domainOf } from './emailDomain.js'
import { isDisposableDomain } from './disposableDomains.js'

const code = (c) => Object.assign(new Error(c), { code: c })
const resolver = ({ mx = [], a = [], aaaa = [] } = {}) => ({
  resolveMx: async () => {
    if (mx instanceof Error) throw mx
    if (!mx.length) throw code('ENODATA')
    return mx
  },
  resolve4: async () => {
    if (a instanceof Error) throw a
    if (!a.length) throw code('ENODATA')
    return a
  },
  resolve6: async () => {
    if (aaaa instanceof Error) throw aaaa
    if (!aaaa.length) throw code('ENODATA')
    return aaaa
  },
})

test('AC-1: a domain with a mail server is accepted; one with only an address record is accepted', async () => {
  assert.deepEqual(await checkEmailDomain('a@college.edu.in', { resolver: resolver({ mx: [{ exchange: 'mx.college.edu.in', priority: 10 }] }) }), { ok: true })
  assert.deepEqual(await checkEmailDomain('a@small-shop.in', { resolver: resolver({ a: ['203.0.113.5'] }) }), { ok: true })
  assert.deepEqual(await checkEmailDomain('a@v6only.in', { resolver: resolver({ aaaa: ['2001:db8::1'] }) }), { ok: true })
})

test('AC-1: a made up domain, a domain with nothing, and a null mail record are refused', async () => {
  assert.deepEqual(await checkEmailDomain('a@asdkjhqwe.com', { resolver: { ...resolver(), resolveMx: async () => { throw code('ENOTFOUND') } } }), { ok: false, reason: 'no_mail_server' })
  assert.deepEqual(await checkEmailDomain('a@nothing.in', { resolver: resolver() }), { ok: false, reason: 'no_mail_server' })
  assert.deepEqual(await checkEmailDomain('a@example.org', { resolver: resolver({ mx: [{ exchange: '', priority: 0 }] }) }), { ok: false, reason: 'no_mail_server' })
  assert.deepEqual(await checkEmailDomain('a@example.org', { resolver: resolver({ mx: [{ exchange: '.', priority: 0 }] }) }), { ok: false, reason: 'no_mail_server' })
  assert.deepEqual(await checkEmailDomain('a@nodot', { resolver: resolver() }), { ok: false, reason: 'no_mail_server' })
})

test('AC-1: throwaway providers and their subdomains are refused without a lookup', async () => {
  const never = { resolveMx: async () => assert.fail('no lookup'), resolve4: async () => assert.fail('no lookup'), resolve6: async () => assert.fail('no lookup') }
  assert.deepEqual(await checkEmailDomain('x@mailinator.com', { resolver: never }), { ok: false, reason: 'disposable' })
  assert.deepEqual(await checkEmailDomain('x@Sub.YopMail.com', { resolver: never }), { ok: false, reason: 'disposable' })
  assert.equal(isDisposableDomain('gmail.com'), false)
  assert.equal(isDisposableDomain('notmailinator.com'), false)
})

test('AC-2: a DNS fault or a slow lookup lets the email through', async () => {
  assert.deepEqual(await checkEmailDomain('a@x.in', { resolver: resolver({ mx: code('ESERVFAIL') }) }), { ok: true })
  assert.deepEqual(await checkEmailDomain('a@x.in', { resolver: resolver({ mx: code('ECONNREFUSED') }) }), { ok: true })
  const slow = { resolveMx: () => new Promise(() => {}), resolve4: () => new Promise(() => {}), resolve6: () => new Promise(() => {}) }
  const started = Date.now()
  assert.deepEqual(await checkEmailDomain('a@x.in', { resolver: slow, timeoutMs: 50 }), { ok: true })
  assert.ok(Date.now() - started < 1000)
  assert.deepEqual(await checkEmailDomain('a@x.in'), { ok: true }, 'no resolver given: nothing to check')
})

test('domainOf takes the part after the last @', () => {
  assert.equal(domainOf(' Raksha@YZIWorks.com '), 'yziworks.com')
})
