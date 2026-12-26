// Spec 0020 (AC-15): ask the server to check an application's fields before the OTP widget opens, so nobody
// verifies a code only to be refused for a field. Any problem answers "no field error", so a form never gets
// stuck on this check (the server checks again when the application is sent).
export async function applicationFieldError(formType, formData) {
  try {
    const response = await fetch('/.netlify/functions/check-application', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formType, formData }),
    })
    if (response.status !== 400) return null
    const data = await response.json()
    return data?.field ? { field: data.field, message: data.error || 'Please check this field' } : null
  } catch {
    return null
  }
}
