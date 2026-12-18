// Throwaway email providers (spec 0013 AC-1). A short list written by hand from well known services, so the
// check works today. It can be replaced by a longer open list later (the spec asks to ask you before any
// download). A domain matches when it equals an entry or is a subdomain of one.
export const DISPOSABLE_DOMAINS = [
  '10minutemail.com',
  '10minutemail.net',
  '20minutemail.com',
  'burnermail.io',
  'dispostable.com',
  'discard.email',
  'emailondeck.com',
  'fakeinbox.com',
  'fakemail.net',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'inboxbear.com',
  'mail-temp.com',
  'maildrop.cc',
  'mailinator.com',
  'mailnesia.com',
  'mailsac.com',
  'mintemail.com',
  'minuteinbox.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'sharklasers.com',
  'spam4.me',
  'spamgourmet.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempinbox.com',
  'tempmail.com',
  'tempmail.net',
  'tempmailo.com',
  'throwawaymail.com',
  'tmpmail.net',
  'tmpmail.org',
  'trashmail.com',
  'trashmail.de',
  'trashmail.net',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]

const SET = new Set(DISPOSABLE_DOMAINS)

export function isDisposableDomain(domain) {
  const parts = String(domain ?? '').toLowerCase().split('.')
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (SET.has(parts.slice(i).join('.'))) return true
  }
  return false
}
