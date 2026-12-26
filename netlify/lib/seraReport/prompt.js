// Builds the report prompt and the strict JSON schema for the LLM's answer.
// Pure: no env, no network. The LLM only RATES (1–5) and QUOTES; every number
// on the report is computed in code afterwards (scoring.js, metrics.js).
import { LEVEL_CALIBRATION, SERA_SKILLS } from '../../../src/config/seraRubric.js'
import { GROWTH_KINDS } from '../../../src/shared/seraReportSchema.js'
import { describeLevel, LEVEL_IDS, redactContacts } from '../seraResume/profile.js'
import { formatTimestamp } from '../../../src/shared/seraReportSchema.js'

// Call the LLM with a low temperature (if the model supports it) and JSON output only.
export const REPORT_LLM_OPTIONS = { temperature: 0.2 }

const SKILL_IDS = SERA_SKILLS.map((s) => s.id)
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] })
const moment = {
  round: { type: 'string', enum: ['screening', 'hr', 'final'] },
  timestamp: { type: 'number' },
}
const quote = {
  type: 'object',
  properties: { text: { type: 'string' }, ...moment },
  required: ['text', 'round', 'timestamp'],
  additionalProperties: false,
}
const point = {
  type: 'object',
  properties: { text: { type: 'string' }, ...moment },
  required: ['text', 'round', 'timestamp'],
  additionalProperties: false,
}
const growthPoint = {
  type: 'object',
  properties: { text: { type: 'string' }, kind: { type: 'string', enum: GROWTH_KINDS }, ...moment },
  required: ['text', 'kind', 'round', 'timestamp'],
  additionalProperties: false,
}

// OpenAI strict json_schema (every property required; "optional" = nullable).
export const REPORT_LLM_SCHEMA = {
  type: 'object',
  properties: {
    candidateLevel: { type: 'string', enum: LEVEL_IDS },
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ...moment,
          ratings: {
            type: 'object',
            properties: Object.fromEntries(SKILL_IDS.map((id) => [id, nullable({ type: 'integer', minimum: 1, maximum: 5 })])),
            required: SKILL_IDS,
            additionalProperties: false,
          },
        },
        required: ['round', 'timestamp', 'ratings'],
        additionalProperties: false,
      },
    },
    skillQuotes: {
      type: 'object',
      properties: Object.fromEntries(SKILL_IDS.map((id) => [id, nullable(quote)])),
      required: SKILL_IDS,
      additionalProperties: false,
    },
    summary: nullable({ type: 'string' }),
    roundNotes: {
      type: 'object',
      properties: { screening: nullable({ type: 'string' }), hr: nullable({ type: 'string' }), final: nullable({ type: 'string' }) },
      required: ['screening', 'hr', 'final'],
      additionalProperties: false,
    },
    strengths: { type: 'array', items: point },
    growth: { type: 'array', items: growthPoint },
    resumeLinks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { resumeFact: { type: 'string' }, tip: { type: 'string' } },
        required: ['resumeFact', 'tip'],
        additionalProperties: false,
      },
    },
    rewrite: nullable({
      type: 'object',
      properties: { question: { type: 'string' }, youSaid: { type: 'string' }, stronger: { type: 'string' }, ...moment },
      required: ['question', 'youSaid', 'stronger', 'round', 'timestamp'],
      additionalProperties: false,
    }),
    offerFit: {
      type: 'array',
      items: {
        type: 'object',
        properties: { requirement: { type: 'string' }, shown: { type: 'boolean' }, quote: nullable(quote) },
        required: ['requirement', 'shown', 'quote'],
        additionalProperties: false,
      },
    },
    plan: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          horizon: { type: 'string', enum: ['30d', '1-3m', '6-12m'] },
          title: { type: 'string' },
          text: { type: 'string' },
          skills: { type: 'array', items: { type: 'string' } },
        },
        required: ['horizon', 'title', 'text', 'skills'],
        additionalProperties: false,
      },
    },
  },
  required: ['candidateLevel', 'answers', 'skillQuotes', 'summary', 'roundNotes', 'strengths', 'growth', 'resumeLinks', 'rewrite', 'offerFit', 'plan'],
  additionalProperties: false,
}

const formatTranscript = (transcript) =>
  transcript
    .map((t) => `[${t.round} ${formatTimestamp(t.start)} | t=${t.start}] ${t.role === 'agent' ? 'Sera' : 'Candidate'}: ${t.text}`)
    .join('\n')

const formatRubric = () =>
  SERA_SKILLS.map(
    (s) => `${s.id} (${s.label}):\n${Object.entries(s.anchors).map(([n, text]) => `  ${n} = ${text}`).join('\n')}`,
  ).join('\n\n')

export const RESUME_PROMPT_CHARS = 3500

// transcript: [{ role: 'agent'|'user', text, start, end, round }]
// resumeHighlights: short string from the resume check; resumeText: the resume's text (contact details are removed here)
// profile: { level, yearsExperience } from the resume check, or null for sessions read before it existed
// route: 'student' | 'visitor' (New User); rounds: the round ids that ran; chosenOffer: { company, role, skills } | null
// (`route` is part of the call signature but doesn't change the prompt: both
// routes run the same rounds.)
export function buildReportPrompt({ transcript, resumeHighlights, resumeText, profile, rounds, chosenOffer }) {
  const offerBlock =
    chosenOffer?.practice
      ? `The candidate practised for ONE REAL job listing: ${chosenOffer.role} at ${chosenOffer.company}.
Job requirements to check, in this order: ${chosenOffer.skills.join('; ')}.`
      : chosenOffer
        ? `The candidate chose a PRACTICE offer: ${chosenOffer.role} at ${chosenOffer.company} (an invented company).
Offer requirements to check, in this order: ${chosenOffer.skills.join('; ')}.`
        : 'No offer was chosen. Return offerFit as an empty array.'
  const knownLevel = describeLevel(profile ?? {})
  const levelBlock = Object.entries(LEVEL_CALIBRATION).map(([id, text]) => `   - ${id}: ${text}`).join('\n')

  return `You are writing the evidence for a practice interview report. Sera, an AI interviewer, and two colleagues just interviewed a candidate. You RATE and QUOTE only — code computes every score afterwards. Show the candidate what they demonstrated, what is still unproven, and how to improve — fairly, like a good interviewer giving feedback after a real interview.

RULES — follow all of them:
0. candidateLevel: "fresher", "early" or "experienced", from the resume below${knownLevel ? ` (the resume check said: ${knownLevel})` : ''}. Judge every rating at THIS level:
${levelBlock}
1. Rate only the candidate's real answers to interview questions. Leave out greetings, small talk, "yes/okay/ready", requests to repeat a question and other one-line acknowledgements: they are not answers and get no rating. For each real answer, rate each skill 1–5 using ONLY the anchored rubric below, at the candidate's level. Use null for any skill the answer gives no evidence for — no evidence is NOT a low rating. An answer may span several consecutive candidate lines: identify it by its round and the "t=" start time of its FIRST line, exactly as shown in the transcript.
1a. Rate the evidence the answer demonstrates, not its polish. These are short spoken answers (about 45 seconds), transcribed by speech-to-text:
   - A clear, relevant, honest answer is a 3: adequate evidence for the role at their level. A 3 means "meets the bar" — it is a good result, not a weak one.
   - 4 = strong evidence: clear reasoning, a useful example or meaningful detail. 5 = exceptional evidence, depth or judgement for the role and level.
   - 1 = incorrect, irrelevant, or almost no usable evidence. 2 = partly relevant but misses important reasoning, steps or accuracy.
   - A longer or more fluent answer is not by itself a higher rating, and a short one is not by itself lower.
   - Never mark down for accent, Hinglish, grammar slips, filler words, speech-to-text errors, a short pause, or nerves in the first answer.
   - If an answer sits between two levels and there is evidence for the higher one, give the higher one.
2. Every quote MUST be copied WORD FOR WORD from the candidate's lines in the transcript (a continuous span, at least 4 words). Give the round and the "t=" start time of that line. Never paraphrase inside a quote, never quote Sera.
3. If there is not enough evidence for a skill or a round, return null. NEVER guess, never fill gaps.
4. Every strength and growth point must point to one specific moment (round + t= of the candidate line it is about). At most 3 of each. Each growth point has a "kind", and its wording must match it:
   - "gap": the answer showed a real gap (e.g. a wrong step or a risky choice). Say what was missing.
   - "not_shown": the interview gave no real chance to show this, so it is unproven, not absent. Say "you did not get to show…", never "you lack…".
   - "more_specific": the answer was relevant but could be more specific. Say exactly what to add (e.g. the issue, what you did, why, the outcome) or how to open (answer the question directly first, then explain).
5. offerFit: mark a requirement "shown": true ONLY if a word-for-word quote supports it; otherwise "shown": false with quote null.
6. ${chosenOffer?.practice ? "The company and role of the real job listing above may be named. Never mention or invent any other company, except employers named in the candidate's own resume." : "Company names are practice examples only. Never mention or invent real companies, except employers named in the candidate's own resume."}
7. Plain, direct, encouraging language, addressed to the candidate as "you" — the tone of a helpful interviewer giving feedback after the interview. Name what went well before what to improve. No praise without evidence, no filler, no flattery. Write "resume", never "résumé".
8. rewrite: pick ONE candidate answer that could be stronger. "question" = Sera's question copied from the transcript, "youSaid" = the candidate's answer copied word for word, "stronger" = an EXAMPLE of a stronger answer that uses only facts the candidate said in the interview or that are written in their resume (do not invent achievements, numbers or employers).
9. plan: exactly 3 steps (horizons "30d", "1-3m", "6-12m"), each with 2 skills, tied to the gaps you found and built on the candidate's real background from the resume (their tools, roles and projects), at their level.
10. summary: 2–3 sentences, in this order: what the candidate demonstrated (name real skills or experience), what is still unproven or could be clearer, and one concrete next step. roundNotes: one line per round that ran (${rounds.join(', ')}); null for a round that did not run or has no evidence.
11. resumeLinks: up to 2 items where the resume shows relevant experience the candidate did NOT use in an answer that needed it. "resumeFact" = a phrase copied WORD FOR WORD from the resume text below (at least 3 words); "tip" = one sentence on which question it would have helped and how to bring it in. Empty array if there is none.
12. Output JSON only, matching the schema.

THE RESUME is for candidateLevel, for understanding their background, and for resumeLinks, the rewrite and the plan. NEVER rate from it and never present it as something they said: ratings come only from the interview.

RUBRIC (anchors per skill):
${formatRubric()}

${offerBlock}

Resume highlight: ${String(resumeHighlights || 'not given').slice(0, 300)}
Resume text (contact details removed):
"""
${redactContacts(resumeText).slice(0, RESUME_PROMPT_CHARS) || 'not available'}
"""

TRANSCRIPT:
"""
${formatTranscript(transcript)}
"""`
}
