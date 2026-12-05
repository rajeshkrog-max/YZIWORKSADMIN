// What the rest of Sera knows about a candidate from their resume: experience
// level, years, and a short factual brief. Read once, in the resume check at
// upload (no extra LLM call), and used by the offers, the interviewers and the
// report. Pure: no env, no network.

export const EXPERIENCE_LEVELS = {
  fresher: { label: 'Fresher (0–1 year of work)' },
  early: { label: 'Early career (1–3 years of work)' },
  experienced: { label: 'Experienced (3+ years of work)' },
}
export const LEVEL_IDS = Object.keys(EXPERIENCE_LEVELS)

// Added to the resume check's strict JSON schema (every property required).
export const RESUME_PROFILE_PROPERTIES = {
  level: { type: 'string', enum: LEVEL_IDS },
  yearsExperience: { anyOf: [{ type: 'number' }, { type: 'null' }] },
  brief: { type: 'string' },
}

// Added to the resume check's prompt, in the "If it IS a resume" list.
export const RESUME_PROFILE_INSTRUCTIONS = `  - level: "fresher" (student, recent graduate, or under 1 year of paid work), "early" (1–3 years of paid work) or "experienced" (more than 3 years). Count internships as under a year unless they add up to more.
  - yearsExperience: total years of paid work as a number (e.g. 0, 1.5, 6), or null if the resume does not say
  - brief: 2–3 plain sentences an interviewer can rely on: latest role and employer type, the main tools or skills they actually used, and one or two real projects or results. Only facts that are in the text; no praise, no guesses, no contact details. Write it without the person's name and without he/she/they, in note form (e.g. "Senior support specialist at a B2B SaaS company since 2019. Runs the Zendesk queue…").`

// Resume check output → the stored profile ({ level, yearsExperience, brief }), or null fields when absent.
export function resumeProfile(check) {
  const level = LEVEL_IDS.includes(check?.level) ? check.level : null
  const years = Number.isFinite(check?.yearsExperience) && check.yearsExperience >= 0 ? Math.round(check.yearsExperience * 10) / 10 : null
  const brief = typeof check?.brief === 'string' && check.brief.trim() ? check.brief.trim().slice(0, 600) : null
  return { level, yearsExperience: years, brief }
}

// The resume text with contact details removed, for prompts that only need the content.
export function redactContacts(text) {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    // 10+ digits is a phone number; a date range like "2019 - 2023" (8 digits) stays.
    .replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? '[phone]' : m))
    .replace(/https?:\/\/\S+|(?:www\.|linkedin\.com\/|github\.com\/)\S+/gi, '[link]')
}

// "Experienced (3+ years of work), about 6 years" | "" when unknown.
export function describeLevel({ level, yearsExperience } = {}) {
  if (!level) return ''
  const years = yearsExperience != null && yearsExperience > 0 ? `, about ${yearsExperience} year${yearsExperience === 1 ? '' : 's'}` : ''
  return `${EXPERIENCE_LEVELS[level].label}${years}`
}
