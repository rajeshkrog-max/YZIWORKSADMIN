// Checks the LLM's output against the real transcript. Anything it can't find
// is removed — never shown. Pure: no env, no network. The caller logs `dropped`.
import { normalise } from './metrics.js'
import { GROWTH_KINDS, LEVELS } from '../../../src/shared/seraReportSchema.js'

const MIN_QUOTE_WORDS = 4
const MOMENT_TOLERANCE_SECONDS = 3

// A quote counts only if (normalised) it appears inside one candidate line of
// the SAME round the LLM gave. The timestamp is then taken from the transcript.
function findQuote(quote, transcript) {
  if (!quote?.text) return null
  const needle = normalise(quote.text)
  if (needle.split(' ').filter(Boolean).length < MIN_QUOTE_WORDS) return null
  const lines = transcript.filter((t) => t.role === 'user' && t.round === quote.round && normalise(t.text).includes(needle))
  if (!lines.length) return null
  const best = lines.find((t) => Math.abs(t.start - quote.timestamp) <= MOMENT_TOLERANCE_SECONDS) ?? lines[0]
  return { text: quote.text.trim(), round: best.round, timestamp: best.start }
}

// A "moment" must be a real candidate line (same round, start within ±3 s,
// or a time inside that line when speech-to-text split one answer up).
const within = (t, ts) => Math.abs(t.start - ts) <= MOMENT_TOLERANCE_SECONDS || (ts >= t.start && ts <= t.end)
function findMoment(item, transcript) {
  const line = transcript.find(
    (t) => t.role === 'user' && t.round === item?.round && Number.isFinite(item?.timestamp) && within(t, item.timestamp),
  )
  return line ? { round: line.round, timestamp: line.start } : null
}

const hasAgentLine = (text, transcript) =>
  transcript.some((t) => t.role === 'agent' && normalise(t.text).includes(normalise(text)))

const MIN_RESUME_FACT_WORDS = 3

// resumeText: the candidate's resume text; resume facts must appear in it word for word.
// → { verified, dropped: [{ path, reason, text? }] }
export function verifyReport(llmJson, transcript, { resumeText = '' } = {}) {
  const dropped = []
  const drop = (path, reason, text) => dropped.push({ path, reason, ...(text ? { text } : {}) })

  const answers = (llmJson.answers ?? []).filter((a, i) => {
    const moment = findMoment(a, transcript)
    if (!moment) drop(`answers[${i}]`, 'no candidate line at this round/time')
    return Boolean(moment)
  })

  const skillQuotes = {}
  for (const [id, quote] of Object.entries(llmJson.skillQuotes ?? {})) {
    const found = findQuote(quote, transcript)
    if (quote && !found) drop(`skillQuotes.${id}`, 'quote not found in transcript', quote.text)
    skillQuotes[id] = found
  }

  const points = (key) =>
    (llmJson[key] ?? []).slice(0, 3).flatMap((item, i) => {
      const moment = findMoment(item, transcript)
      if (!moment) {
        drop(`${key}[${i}]`, 'no specific moment in the transcript', item?.text)
        return []
      }
      return [{ text: item.text, ...(key === 'growth' && GROWTH_KINDS.includes(item.kind) ? { kind: item.kind } : {}), moment }]
    })

  let rewrite = null
  if (llmJson.rewrite) {
    const said = findQuote({ ...llmJson.rewrite, text: llmJson.rewrite.youSaid }, transcript)
    if (!said) drop('rewrite', '"youSaid" not found in transcript', llmJson.rewrite.youSaid)
    else if (!hasAgentLine(llmJson.rewrite.question, transcript)) drop('rewrite', 'question not found in transcript', llmJson.rewrite.question)
    else rewrite = { question: llmJson.rewrite.question, youSaid: llmJson.rewrite.youSaid, stronger: llmJson.rewrite.stronger, round: said.round, timestamp: said.timestamp }
  }

  const offerFit = (llmJson.offerFit ?? []).map((item, i) => {
    if (!item.shown) return { requirement: item.requirement, shown: false, quote: null }
    const found = findQuote(item.quote, transcript)
    if (!found) drop(`offerFit[${i}]`, '"shown" without a quote from the transcript — marked not shown', item.quote?.text)
    return { requirement: item.requirement, shown: Boolean(found), quote: found }
  })

  const resume = normalise(resumeText)
  const resumeLinks = (llmJson.resumeLinks ?? []).slice(0, 2).flatMap((item, i) => {
    const fact = normalise(item?.resumeFact)
    if (!resume || fact.split(' ').filter(Boolean).length < MIN_RESUME_FACT_WORDS || !resume.includes(fact) || !item?.tip?.trim()) {
      drop(`resumeLinks[${i}]`, 'resume fact not found in the resume', item?.resumeFact)
      return []
    }
    return [{ fact: item.resumeFact.trim(), tip: item.tip.trim() }]
  })

  return {
    verified: {
      candidateLevel: LEVELS.includes(llmJson.candidateLevel) ? llmJson.candidateLevel : null,
      resumeLinks,
      answers,
      skillQuotes,
      summary: llmJson.summary ?? null,
      roundNotes: llmJson.roundNotes ?? {},
      strengths: points('strengths'),
      growth: points('growth'),
      rewrite,
      offerFit,
      plan: llmJson.plan ?? [],
    },
    dropped,
  }
}
