// The quick assessment (scope 28, 29, 32). kind: 'candidate' or 'employer'.
import { mpFetch } from './marketplaceApi'

/** → { title, intro, questions, usage: { left, max, windowDays, nextAt }, attempts } */
export function getAssessment(kind) {
  return mpFetch(`/api/marketplace/me/assessment?kind=${encodeURIComponent(kind)}`)
}
/** → { attempt: { score, tips }, usage }. The answers are read by AI. */
export function sendAssessment(kind, answers) {
  return mpFetch('/api/marketplace/me/assessment', { method: 'POST', json: { kind, answers } })
}
