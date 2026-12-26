import { useState } from 'react'
import { typedFieldError } from './typedIdentity'

const FIELD = 'flex items-center h-[50px] px-4 rounded-[14px] border bg-fg/5 light:bg-white/60 transition-colors border-fg/10 focus-within:border-yzi-cyan/60'
const INPUT = 'flex-1 min-w-0 bg-transparent outline-none text-sm text-fg placeholder:text-fg/40'

// Step 1 without Google: the candidate types a name and an email. The email is not
// verified; it only names the interview (one per email) and is where the report belongs.
function ManualIdentityStep({ value, onChange }) {
  // Spec 0020 (AC-3): a field is checked when it is left, and its message clears as soon as it is right.
  const [left, setLeft] = useState({})
  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value })
  const leave = (key) => () => setLeft((l) => ({ ...l, [key]: true }))
  const nameError = left.name ? typedFieldError('name', value.name) : null
  const emailError = left.email ? typedFieldError('email', value.email) : null
  const emailBad = Boolean(emailError)

  return (
    <div className="flex flex-col gap-3">
      <div>
        <label className={`${FIELD} ${nameError ? '!border-red-500/50' : ''}`}>
          <span className="sr-only">Your name</span>
          <input
            type="text"
            value={value.name}
            onChange={set('name')}
            onBlur={leave('name')}
            placeholder="Your name"
            autoComplete="name"
            maxLength={120}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'sera-name-error' : undefined}
            className={INPUT}
          />
        </label>
        {nameError && (
          <p id="sera-name-error" role="alert" className="mt-1.5 text-xs text-left text-red-400 light:text-red-600">
            {nameError}
          </p>
        )}
      </div>
      <div>
        <label className={`${FIELD} ${emailBad ? '!border-red-500/50' : ''}`}>
          <span className="sr-only">Email</span>
          <input
            type="email"
            inputMode="email"
            value={value.email}
            onChange={set('email')}
            onBlur={leave('email')}
            aria-invalid={emailBad ? true : undefined}
            aria-describedby="sera-email-note"
            placeholder="Email"
            autoComplete="email"
            spellCheck={false}
            maxLength={254}
            className={INPUT}
          />
        </label>
        <p id="sera-email-note" role={emailBad ? 'alert' : undefined} className={`mt-1.5 text-xs text-left ${emailBad ? 'text-red-400 light:text-red-600' : 'text-fg/50'}`}>
          {emailError || 'One interview per email. Use one you check.'}
        </p>
      </div>
    </div>
  )
}

export default ManualIdentityStep
