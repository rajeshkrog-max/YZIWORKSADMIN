import { loadMsg91Script, openMsg91OTP } from './msg91'

/**
 * Opens the MSG91 WhatsApp code widget for a 10 digit number. → the token, or null if cancelled or failed.
 * In `npm run dev` without a widget id it answers at once with the mock token.
 */
export async function whatsAppToken(phone) {
  if (import.meta.env.DEV && import.meta.env.VITE_MSG91_WIDGET_ID === undefined) return 'mock-otp'
  await loadMsg91Script()
  return new Promise((resolve) => {
    openMsg91OTP({
      phone,
      onSuccess: (data) => resolve(data?.message ?? data?.reqId ?? null),
      onFailure: () => resolve(null),
    })
  })
}
