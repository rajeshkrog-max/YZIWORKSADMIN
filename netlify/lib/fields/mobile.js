// Phone cleaning with no Zod, so the browser's typing filters can use it without loading the field rules.

/** Strip space . - ( ), then drop a leading +91, 91 (12 digits) or 0 (11 digits). */
export function cleanMobile(value) {
  let d = String(value ?? '').replace(/[\s.\-()]/g, '')
  if (d.startsWith('+91')) d = d.slice(3)
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d
}
