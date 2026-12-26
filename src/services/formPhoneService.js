// QA 13 Dec item 18: ask the server whether this phone number has already applied on this form, before the
// code is sent. Any problem answers "not taken", so a form never gets stuck on this check.
export async function phoneAlreadyApplied(formType, phone) {
  try {
    const response = await fetch('/.netlify/functions/check-phone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formType, phone }),
    })
    if (!response.ok) return null
    const data = await response.json()
    return data.taken ? data.message || 'This phone number has already been used to apply.' : null
  } catch {
    return null
  }
}
