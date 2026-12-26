# Shared pure modules (netlify/lib/)

## Overview

Pure, unit tested logic for Meet Sera and the work marketplace. For Sera: offers, call variables, login rules, the Vapi squad helpers, the report pipeline and the OpenAI client. `server/index.js` imports these. The `netlify/functions/sera-*` files next to them are legacy and not used in production.

## Key files

| File | Owns |
|---|---|
| openai.js | OpenAI Responses API client (`generateJson`, strict JSON schema, model `gpt-5.6-terra`) |
| seraVapi/ | Vapi call creation, reading a finished call back (`getCall`, `callToEndOfCall`), offer handoff control messages, resumable round timers (`planForResume`), webhook parsing. `index.js` is server only; `clientEvents.js` and `squad.js` are browser safe |
| seraOffers/ | Builds and validates the 3 offers from the résumé |
| seraResume/ | Résumé profile read at upload (level, years, brief), contact redaction; used by offers, call variables and the report |
| seraReport/ | Scoring, report assembly, truth checks, PDF render (`pdfAssets.node.js` loads logo and Noto fonts) |
| seraLogin/, seraCall/ | Login rules, first name cleanup, per round variables and summaries |
| fields/ | Field rules for every form (spec 0020), browser safe: Zod kinds (`kinds.js`), form schemas (`forms.js`), `parseForm` and `formErrors` (old saved values that are unchanged still pass), contact detail detector for free text, route to schema map (`routes.js`), owner data check rules (`dataCheck.js`). `mobile.js` and `dates.js` load no Zod |
| seraPractice/ | Practice, a paid interview for one real job from the feed: the job snapshot, its own reservation key, the single offer |
| marketplace/ | Work marketplace rules: projections (who sees which field), status moves, profile and age rules, job import, JD drafts, filters, matching labels, consent wording, session cookie |
| fixtures/ | Sample transcripts, offers and résumé used by tests and the sample PDF |
| internalEmail.js | Internal website form emails to support@yziworks.com: MSG91 email (template `yzi_internal_notice`) when `MSG91_EMAIL_TEMPLATE_ID` is set, else Resend. Caller passes `env`; used by `send-contact` and `verify-otp` |
| gemini.js, eligibilityStore.js | Unused legacy (Gemini, Netlify Blobs) |

## Commands

```bash
npm test                  # node --test over netlify/lib and server
npm run sample:pdf        # render docs/samples/sera-report-sample.pdf from fixtures
```

## Conventions

- Keep modules pure: no env reads, no network, except `openai.js`, `seraVapi/call.js` and `pdfAssets.node.js`. Callers pass an `llmCall` function in.
- A module imported by the browser must not import Node APIs or read env (`clientEvents.js`, `squad.js`, `src/shared/*`, and in `marketplace/` the files whose header says browser safe).
- Changing marketplace consent wording means a new consent version (`marketplace/consentText.js`).
- Tests sit beside the code as `*.test.js` and use `node:test` with `node:assert/strict`.
- Use fixtures for tests. Never call real Vapi, OpenAI or R2 from a test.
- Offers come only from the candidate's résumé. No canned offers. The one exception is Practice (`seraPractice/`, spec 0016): the single offer is the real job the person clicked, built by one job context call.

## Gotchas

- `pdfjs-dist` is ESM only; `netlify.toml` marks it external for the old Netlify bundle.
- `openai.js` sends `strict: true` JSON schemas, so the model output must match the schema exactly.

## Related specs

- [docs/specs/0006-marketplace-data-model](../../docs/specs/0006-marketplace-data-model/index.md) (projections, statuses, personal fields)
- [docs/specs/0020-field-validation-standard](../../docs/specs/0020-field-validation-standard/index.md) (field kinds, error answers, log only switch)
- [docs/sera-report-spec.md](../../docs/sera-report-spec.md)
- [docs/sera-interview-contract.md](../../docs/sera-interview-contract.md)
- [docs/sera-vapi.md](../../docs/sera-vapi.md)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
