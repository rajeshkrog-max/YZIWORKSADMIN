/** A same site path to go back to after sign in, or My Work (spec 0008 AC-2). Never another site (no open redirect). */
export function safeNext(value) {
  const v = String(value ?? '')
  // URL parsing drops tabs and newlines and reads a backslash as a slash, so "/<tab>/evil.example"
  // would leave the site. Refuse those characters anywhere.
  const odd = [...v].some((c) => c === '\\' || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  return v.startsWith('/') && !v.startsWith('//') && !odd ? v : '/dashboard'
}
