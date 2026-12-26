// The consent asked at a first application (spec 0007, AC-20). Browser safe: no Node APIs.
// Changing the wording means a new version, so every stored consent says what the person agreed to.

export const APPLY_CONSENT_VERSION = '2026-11-29'
export const APPLY_CONSENT_TEXT = 'YZI may use my details for this application.'

export const UNDER_18_MESSAGE =
  "For now you must be 18 or over to apply. We'll open this to under 18s with a parent's consent soon."

// The profile consents (spec 0008, AC-7). A new wording needs a new version, and everyone is asked again.
export const PROFILE_CONSENT_VERSION = '2026-11-30'
export const PROFILE_CONSENT_TEXT = 'YZI may use my profile to match me with work.'
export const SHARE_CONSENT_TEXT = 'YZI may share my profile with employers it matches me with.'
