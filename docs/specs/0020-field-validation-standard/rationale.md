# 0020. Rationale: one field validation standard

## Context

> ⚠️ Premise note: the owner chose to ship this as one release, while the project's build approach is Tracer Bullet (thin slices, each shipped). One release touches about 33 form files, the two live application forms and the paid Sera login. One mistake (for example a code or OTP rule that is too strict) can block applications or paid interviews until a fix ships. The safer framing is to build and check it form by form locally, as the build plan does, and to keep the option of shipping the first slice early if any form needs more time.

> ⚠️ Premise note: refusing contact details in every free text field (the owner's choice) is stricter than most job sites. Most block contact details only in candidate text, so that people go through the platform. On HR job descriptions and the contact form message it will refuse genuine text. This is recorded as a tradeoff, with a review in Follow-up.

On 2026-12-23 a phone number, `9011256256`, was found in the public skill picker. Someone had typed it as a skill and it had been approved. It was switched off by hand. The cause is general. The server checks the type and length of fields, but not what they contain. Nothing stops digits in a name, a phone number in a skill, or a made up web address.

The same checks are also copied around the code. The email pattern appears in four places and the Indian mobile pattern in five, while names, titles, skills and free text have length checks only. The browser and the server each have their own copies, so they can drift apart. The marketing site forms (Early Builders, Early Partners, contact) check only a little in the browser, and the server mostly escapes values for the email it sends.

The site is live, so real people apply and pay for interviews through these forms. A rule that is too strict blocks someone, and one that is too loose lets junk in. Data already stored must not be changed silently.

## Options considered

### Option 1: Zod 4 schemas, shared, browser and server (chosen)

One schema per field kind, built with Zod 4 (classic) in `netlify/lib/fields/`, imported by the React forms and the Node server.

**Pros**: the most common schema library, so it is familiar and well documented. One definition is used on both sides. It gives typed output and consistent error objects.

**Cons**: a new runtime dependency in the browser bundle. Existing hand written checkers (`readProfileInput` and others) are wrapped or replaced, which touches working code.

### Option 2: Own small rules module, no dependency

Hand written checker functions returning `{ ok, field }`, the pattern the server already uses.

**Pros**: no dependency, smallest bundle, matches the existing code, and nothing working is rewritten.

**Cons**: every rule, error message and composition helper is maintained by hand. It is less familiar to a new developer than a standard library.

### Option 3: Valibot schemas

Like Zod, but split into small functions so the browser loads only what it uses.

**Pros**: the smallest browser cost of the schema libraries.

**Cons**: less familiar, and the same rewrite cost as Zod.

### Option 4: Zod Mini

Zod 4 with a functional syntax that tree shakes to about 2 KB.

**Pros**: Zod's engine at a fraction of the bundle size.

**Cons**: a less common syntax that most examples and developers do not use.

## Rationale

I recommended Option 2, an own module, because the server already follows that pattern and adds no dependency. The owner chose Zod 4 classic. Zod 4 is the better fit when "like modern sites" is the goal and future developers will touch these forms. It is the de facto standard, so new code will look like what any developer expects. Zod 4 classic is also far smaller than Zod 3 was: about 5.4 KB gzipped against 12.5 KB, so the bundle concern is minor next to a 400 KB main chunk. The owner chose classic over Mini for its familiar syntax, and that tradeoff is reasonable at this bundle size.

The server stays the authority, because three of the forms post to endpoints any script can call. The browser checks are there for the person filling the form. Error text lives in the schemas, so the browser message and the server's 400 message are the same words.

The legacy pass (AC-12) exists because the site is live. Without it, a person whose stored name came from Google with a digit in it could not save their availability until they fixed their name. That would surprise them and look like a bug. The report (AC-14) shows the owner those records instead, so fixes are a decision, not a side effect.

A same model cross check on 2026-12-23 found 13 decision gaps and 10 soundness issues, and the owner had every recommended fix applied. Among them:
- Date of birth allows ages 14 to 100, because minors with guardian consent are allowed today.
- AI drafted skills that break the rule are flagged, not dropped (the owner's "flag, person fixes" choice).
- Each server family keeps its existing error envelope.
- Pay stays in paise on the wire.
- A precise "unchanged legacy value" test.
- A contact detector that ignores `B.Com`, batch years and lakh amounts.
- A validate only check before the Early forms' OTP.
- A log only safety switch (`FIELD_RULES_LOG_ONLY`) for the Sera, Early and contact routes, the main mitigation for shipping everything in one release.

## Evidence: current state (sampled 2026-12-23)

- Email pattern copies: `netlify/lib/seraLogin/index.js:11`, `server/db/users.js:28`, `server/db/legacySera.js:14`, `src/components/sera/login/typedIdentity.js:1`.
- Mobile pattern copies: `src/pages/SignIn.jsx:14`, `src/components/marketplace/PhoneVerify.jsx:5`, `src/components/sera/login/WhatsAppStep.jsx:7`, `netlify/functions/send-otp.js:12`, `netlify/functions/send-contact.js`.
- Shared helpers that stay and are reused: `cleanLine` and `cleanBlock` in `netlify/lib/marketplace/names.js`, `checkEmailDomain` in `netlify/lib/marketplace/emailDomain.js`, India time age in `netlify/lib/marketplace/age.js`.
- Forms: 33 files under `src/` hold inputs. The heaviest are `HrJobEdit.jsx` (20), `EarlyPartnersForm.jsx` (17), `EarlyBuildersForm.jsx` (17), `Profile.jsx` (13) and `BusinessRequirement.jsx` (11).
- Zod is already in `node_modules` (4.4.3), but only as a dependency of `eslint-plugin-react-hooks`, not of the app.
- OTP lengths in use: 6 (MSG91 widget, Early forms) and 4 (Sera WhatsApp step).

## References

**Project sources**:
- `AGENTS.md`: build approach (Tracer Bullet), "server logic lives in pure modules in `netlify/lib/*`", live site rules, Early forms need explicit instruction (given by the owner on 2026-12-23).
- Spec 0013 (skill approval, email domain check), spec 0006 (personal fields and logging).

**Practices & standards**:
- Validate on the server, and treat browser checks as a convenience.
- Error identification and suggestion (WCAG 2.2, 3.3.1 and 3.3.3).
- Show the error next to the field, keep the typed answer (GOV.UK Design System error message guidance).

**Links** (web verified on 2026-12-23):
- Zod 4 release notes (stable, import paths, bundle sizes): https://zod.dev/v4
- Zod API (z.email, z.url, regex, safeParse): https://zod.dev/api
- GOV.UK Design System, Error message: https://design-system.service.gov.uk/components/error-message/
- WCAG 2.2 Understanding 3.3.1 Error Identification: https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html
- WCAG 2.2 Understanding 3.3.3 Error Suggestion: https://www.w3.org/WAI/WCAG22/Understanding/error-suggestion.html
