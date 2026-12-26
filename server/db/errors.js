// Marketplace errors and their HTTP answers (spec 0006, "Interface surface", errors.js).
// Repositories throw MarketplaceError (or let a Prisma error through); server/marketplace.js turns either
// into { status, body } with toHttpError. Bodies never carry a database message (spec 0005 AC-13).

export class MarketplaceError extends Error {
  constructor(status, body) {
    super(body?.error ?? 'marketplace_error')
    this.name = 'MarketplaceError'
    this.status = status
    this.body = body
  }
}

export class StaleVersionError extends MarketplaceError {
  constructor() {
    super(409, { error: 'stale_version' })
    this.name = 'StaleVersionError'
  }
}

export const notFound = () => new MarketplaceError(404, { error: 'not_found' })
export const forbidden = () => new MarketplaceError(403, { error: 'forbidden' })
export const conflict = (extra = {}) => new MarketplaceError(409, { error: 'conflict', ...extra })
/** 422 invalid. `field` names the input that failed, never its value. */
export const invalid = (field) => new MarketplaceError(422, field ? { error: 'invalid', field } : { error: 'invalid' })
/** 422 or 409 with a named error, for example 'age_rule', 'not_open', 'invalid_transition'. */
export const unprocessable = (error) => new MarketplaceError(422, { error })
export const conflictNamed = (error) => new MarketplaceError(409, { error })

// Sign in refusals (AC-20, "Sign in paths"). Each names the reason so the screen can say what to do.
/** 409: Google claims an unverified account that holds a phone. The body carries only the hint. */
export const confirmPhone = (phoneHint) => new MarketplaceError(409, { error: 'confirm_phone', phoneHint })
/** 409: a typed email whose account holds a different phone. */
export const phoneMismatch = () => conflictNamed('phone_mismatch')
/** 409: a typed email on an account Google verified that holds no phone. */
export const googleSignInRequired = () => conflictNamed('google_sign_in_required')
/** 404: a WhatsApp number no account holds. */
export const noAccount = () => new MarketplaceError(404, { error: 'no_account' })
/** 422: Google said the email is not verified. */
export const emailNotVerified = () => unprocessable('email_not_verified')

/** The SQLSTATE of a database error, looked for on the error, its meta and its cause chain. */
export function sqlState(err) {
  const seen = new Set()
  const queue = [err]
  while (queue.length && seen.size < 12) {
    const e = queue.shift()
    if (!e || typeof e !== 'object' || seen.has(e)) continue
    seen.add(e)
    for (const code of [e.originalCode, e.code]) {
      if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) && !/^P\d{4}$/.test(code)) return code
    }
    queue.push(e.cause, e.meta?.driverAdapterError, e.meta?.driverAdapterError?.cause)
  }
  return null
}

/** True for a unique violation, whichever layer reports it. */
export const isUniqueViolation = (err) => err?.code === 'P2002' || sqlState(err) === '23505'

/**
 * { status, body } for a known error, or null for anything else (the caller answers 500).
 * P2002 / 23505 → 409 conflict; P2003 / 23503 / 23514 / 22P02 → 422 invalid; P2025 → 404.
 */
export function toHttpError(err) {
  if (err instanceof MarketplaceError) return { status: err.status, body: err.body }
  if (isUniqueViolation(err)) return { status: 409, body: { error: 'conflict' } }
  if (err?.code === 'P2025') return { status: 404, body: { error: 'not_found' } }
  if (err?.code === 'P2003') return { status: 422, body: { error: 'invalid' } }
  const state = sqlState(err)
  if (state === '23503' || state === '23514' || state === '22P02' || state === '23502') {
    return { status: 422, body: { error: 'invalid' } }
  }
  return null
}
