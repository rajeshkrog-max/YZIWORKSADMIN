// Demo accounts (spec 0012 addendum). A demo person signs in by typing the demo email and nothing else, so
// these accounts must never carry admin, HR or owner rights: those need a Google verified email, and a demo
// account never has one. They are also look only: server/marketplace.js refuses every write except sign in and
// sign out, because one demo account is shared by everyone who types its email. Browser safe: no env, no Node.

export const DEMO_DOMAIN = 'demo.yziworks.com'

export const DEMO_ACCOUNTS = Object.freeze([
  Object.freeze({ email: `candidate@${DEMO_DOMAIN}`, name: 'Demo Candidate', kind: 'candidate', about: 'A ready profile to look at: browse jobs, open the profile and My Work. Look only.' }),
  Object.freeze({ email: `newcomer@${DEMO_DOMAIN}`, name: 'Demo Newcomer', kind: 'newcomer', about: 'A brand new account with an empty profile, to see a first visit. Look only.' }),
  Object.freeze({ email: `business@${DEMO_DOMAIN}`, name: 'Demo Business Owner', kind: 'business', about: 'An approved business: its dashboard and pages. Look only.' }),
])

export const normaliseDemoEmail = (email) => String(email ?? '').trim().toLowerCase()

/** The demo account for a typed email, or null. */
export const demoAccountFor = (email) => DEMO_ACCOUNTS.find((a) => a.email === normaliseDemoEmail(email)) ?? null

/** True for any address in the demo domain, even one that is not on the list. */
export const isDemoEmail = (email) => normaliseDemoEmail(email).endsWith(`@${DEMO_DOMAIN}`)

export const DEMO_BLOCKED = Object.freeze({ error: 'demo_account', message: 'This is a demo account, so this action is switched off. Sign in with your own account to do it.' })
