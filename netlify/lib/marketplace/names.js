// Name and text cleanup shared by the import and the HR forms (spec 0007, AC-6, calls 14 and 16). Pure.

// Control characters except tab and line breaks (those are handled per field).
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200D\u2060\uFEFF]/g

/** One line text: control characters gone, any run of white space made one space, trimmed. */
export function cleanLine(value) {
  if (value == null) return ''
  return String(value).replace(CONTROL, '').replace(/\s+/g, ' ').trim()
}

/** Multi line text: control characters gone, line ends made \n, spaces at line ends and around the text trimmed. */
export function cleanBlock(value) {
  if (value == null) return ''
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The key two names are compared by: trimmed, spaces collapsed, lower case (same as the SQL indexes). */
export function nameKey(value) {
  return cleanLine(value).toLowerCase()
}

/** A key for headers and enum like cells: lower case, spaces, underscores and hyphens removed. */
export function looseKey(value) {
  return cleanLine(value).toLowerCase().replace(/[\s_-]+/g, '')
}

/** A tag slug from a label: lower case words joined by underscores (spec 0006 slug rule). */
export function tagSlug(label) {
  return cleanLine(label)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
}
