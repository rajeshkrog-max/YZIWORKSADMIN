// The employer's masked label (spec 0006). Jobs no longer use it: spec 0007 masks per job, in the
// database view public_jobs (mask_company_text), so the old maskText helper is gone.

/** "A Pune Logistics company", or "A company" when the city or the industry is missing. */
export function defaultMaskedLabel(cityLabel, industryLabel) {
  const city = String(cityLabel ?? '').trim()
  const industry = String(industryLabel ?? '').trim()
  if (!city || !industry) return 'A company'
  return `A ${city} ${industry} company`
}
