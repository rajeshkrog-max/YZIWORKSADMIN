// The message line under a field (spec 0020, AC-3): linked to the input by aria-describedby (fv.props),
// red for an error, quiet for the soft note on a stored value that predates the rules (AC-12).
export default function FieldError({ fv, name, className = '' }) {
  const error = fv.errors[name]
  const note = fv.note(name)
  if (!error && !note) return null
  return (
    <span
      id={fv.errorId(name)}
      role={error ? 'alert' : undefined}
      className={`mt-1.5 block text-xs leading-relaxed ${error ? 'text-red-500' : 'text-amber-400 light:text-amber-700'} ${className}`}
    >
      {error || note}
    </span>
  )
}

