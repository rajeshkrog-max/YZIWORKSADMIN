// Opportunity slugs (spec 0006 call 4). The public address is /work/<ref>-<slug>; lookups use the ref
// only, so a slug may change with the title while the ref never does (AC-16).

const MAX = 80

/** Lower case ASCII words joined by "-", accents folded, everything else dropped. */
function words(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** "Data entry operator" + "Pune" → "data-entry-operator-pune". A title with no ASCII words gives "work". */
export function opportunitySlug(title, cityLabel) {
  const head = words(title) || 'work'
  const city = words(cityLabel)
  let slug = city && !head.endsWith(city) ? `${head}-${city}` : head
  if (slug.length > MAX) {
    slug = slug.slice(0, MAX)
    // Cut at a word boundary when one is reasonably close, never leave a trailing "-".
    const lastDash = slug.lastIndexOf('-')
    if (lastDash > MAX / 2) slug = slug.slice(0, lastDash)
    slug = slug.replace(/-+$/g, '')
  }
  return slug || 'work'
}
