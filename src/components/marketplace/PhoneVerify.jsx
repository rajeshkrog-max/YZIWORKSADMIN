import { useState } from 'react'
import { whatsAppToken } from '../../utils/whatsAppToken'
import { INPUT } from './ui'
import { indianMobile } from '../../../netlify/lib/fields/kinds.js'
import { phoneInput } from '../forms/useFieldForm'

/**
 * A 10 digit Indian mobile number with a "Send code" button (spec 0013 AC-4, AC-5). `value` is
 * { number, token }; the token exists only after the person entered the code for exactly that number.
 * Changing the number drops the token. If the number is already confirmed on the account the server
 * asks for no code, so the form may be sent without one.
 */
export default function PhoneVerify({ id, value, onChange, disabled = false }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const number = phoneInput(value.number)
  const valid = indianMobile.safeParse(number).success // spec 0020: the shared rule

  async function verify() {
    setError('')
    if (!valid) return setError('Enter a valid 10 digit Indian mobile number.')
    setBusy(true)
    try {
      const token = await whatsAppToken(number)
      if (token) onChange({ number, token })
      else setError("We couldn't verify this number. Please try again.")
    } catch {
      setError("We couldn't verify this number. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          id={id}
          className={INPUT}
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="10 digit mobile number"
          value={value.number}
          disabled={disabled}
          onChange={(e) => {
            setError('')
            onChange({ number: phoneInput(e.target.value), token: null }) // AC-2: letters never get in
          }}
        />
        <button
          type="button"
          onClick={verify}
          disabled={disabled || busy || value.token != null}
          className="shrink-0 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white transition hover:bg-[#1ebe5b] disabled:opacity-50"
        >
          {value.token ? 'Verified ✓' : busy ? 'Opening…' : 'Send code'}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-red-400 light:text-red-600">{error}</p>}
    </div>
  )
}
