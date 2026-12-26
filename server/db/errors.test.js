// Spec 0006 errors.js: how a thrown error becomes the HTTP answer a marketplace route sends
// (covers: AC-3 409 conflict, AC-9 422, AC-10 409 stale_version, AC-12 404). Pure. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  confirmPhone,
  emailNotVerified,
  googleSignInRequired,
  noAccount,
  phoneMismatch,
  MarketplaceError,
  StaleVersionError,
  conflict,
  conflictNamed,
  forbidden,
  invalid,
  isUniqueViolation,
  notFound,
  sqlState,
  toHttpError,
  unprocessable,
} from './errors.js'

test('marketplace errors keep their own status and body', () => {
  assert.deepEqual(toHttpError(notFound()), { status: 404, body: { error: 'not_found' } })
  assert.deepEqual(toHttpError(forbidden()), { status: 403, body: { error: 'forbidden' } })
  assert.deepEqual(toHttpError(conflict({ applicationId: 'a1' })), { status: 409, body: { error: 'conflict', applicationId: 'a1' } })
  assert.deepEqual(toHttpError(conflictNamed('not_eligible')), { status: 409, body: { error: 'not_eligible' } })
  assert.deepEqual(toHttpError(new StaleVersionError()), { status: 409, body: { error: 'stale_version' } })
  assert.deepEqual(toHttpError(invalid('apply_by')), { status: 422, body: { error: 'invalid', field: 'apply_by' } })
  assert.deepEqual(toHttpError(invalid()), { status: 422, body: { error: 'invalid' } })
  assert.deepEqual(toHttpError(unprocessable('age_rule')), { status: 422, body: { error: 'age_rule' } })
  assert.ok(new StaleVersionError() instanceof MarketplaceError)
})

test('a unique violation is 409 conflict whichever layer reports it', () => {
  const prismaStyle = Object.assign(new Error('Unique constraint failed on email priya@example.com'), { code: 'P2002' })
  const adapterStyle = Object.assign(new Error('x'), { meta: { driverAdapterError: { cause: { originalCode: '23505' } } } })
  const causeStyle = new Error('x', { cause: { code: '23505' } })
  for (const err of [prismaStyle, adapterStyle, causeStyle]) {
    assert.equal(isUniqueViolation(err), true)
    assert.deepEqual(toHttpError(err), { status: 409, body: { error: 'conflict' } })
  }
})

test('the body never carries the database message (it can quote a personal value)', () => {
  const err = Object.assign(new Error('duplicate key value (email)=(priya@example.com)'), { code: 'P2002' })
  assert.doesNotMatch(JSON.stringify(toHttpError(err)), /priya/)
})

test('foreign key, check, bad uuid and not null failures are 422 invalid; a missing record is 404', () => {
  const viaAdapter = (code) => Object.assign(new Error('x'), { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: code } } } })
  for (const code of ['23503', '23514', '22P02', '23502']) {
    assert.deepEqual(toHttpError(viaAdapter(code)), { status: 422, body: { error: 'invalid' } }, code)
  }
  assert.deepEqual(toHttpError(Object.assign(new Error('x'), { code: 'P2003' })), { status: 422, body: { error: 'invalid' } })
  assert.deepEqual(toHttpError(Object.assign(new Error('x'), { code: 'P2025' })), { status: 404, body: { error: 'not_found' } })
})

test('anything unknown is left to the caller (it answers 500)', () => {
  assert.equal(toHttpError(new Error('plain bug')), null)
  assert.equal(toHttpError(Object.assign(new Error('x'), { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: '42501' } } } })), null)
  assert.equal(toHttpError(null), null)
  assert.equal(toHttpError(undefined), null)
})

test('sqlState finds a SQLSTATE deep in the chain, ignores Prisma P codes, and survives a cycle', () => {
  assert.equal(sqlState(Object.assign(new Error('x'), { code: 'P2010' })), null)
  assert.equal(sqlState(new Error('a', { cause: new Error('b', { cause: { originalCode: '23514' } }) })), '23514')
  const loop = { code: 'nope' }
  loop.cause = loop
  assert.equal(sqlState(loop), null)
  assert.equal(sqlState('not an object'), null)
})

test('AC-20: the sign in refusals carry their own name and body, and confirm_phone only the hint', () => {
  assert.deepEqual(toHttpError(confirmPhone('…3210')), { status: 409, body: { error: 'confirm_phone', phoneHint: '…3210' } })
  assert.deepEqual(toHttpError(phoneMismatch()), { status: 409, body: { error: 'phone_mismatch' } })
  assert.deepEqual(toHttpError(googleSignInRequired()), { status: 409, body: { error: 'google_sign_in_required' } })
  assert.deepEqual(toHttpError(noAccount()), { status: 404, body: { error: 'no_account' } })
  assert.deepEqual(toHttpError(emailNotVerified()), { status: 422, body: { error: 'email_not_verified' } })
})
