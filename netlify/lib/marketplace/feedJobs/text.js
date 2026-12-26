// Plain text from what a job board sends (spec 0016). Source HTML is never kept or shown: it is turned into text here,
// on the server, so nothing a board sends can reach a visitor as markup. Pure.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', bull: '-', euro: 'EUR', pound: 'GBP', copy: '(c)' }

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
      return Number.isInteger(code) && code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' '
    }
    return ENTITIES[name.toLowerCase()] ?? ' '
  })
}

/** HTML to readable text: block tags become line breaks, list items become "- ", every other tag is dropped. */
export function htmlToText(html, maxChars = 6000) {
  const raw = String(html ?? '')
  if (!raw) return ''
  let text = raw
    .replace(/<(script|style|iframe|object|embed|noscript)[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|ul|ol|tr|table|section|article|blockquote)\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
  text = decodeEntities(text)
  text = decodeEntities(text) // &amp;nbsp; style double encoding
  text = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return truncate(text, maxChars)
}

/** One line: no line breaks, no angle brackets, collapsed spaces, cut to `max` characters. */
export function oneLine(value, max = 200) {
  const s = decodeEntities(String(value ?? ''))
    .replace(/<[^>]*>/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return truncate(s, max)
}

export function truncate(text, max) {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.7 ? cut.slice(0, space) : cut).trimEnd()}…`
}
