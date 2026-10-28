// Scores computed IN CODE from the LLM's 1–5 ratings — the LLM never picks the
// final numbers. Pure: no env, no network.
import { bandFor, ratingToScore } from '../../../src/config/seraRubric.js'

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)
const valid = (r) => Number.isInteger(r) && r >= 1 && r <= 5

// With `trimFrom` values or more, leave out the single best and worst (one
// stumble or one lucky answer doesn't decide the score, as on a panel).
const trimmedMean = (xs, trimFrom) => {
  if (!trimFrom || xs.length < trimFrom) return mean(xs)
  return mean([...xs].sort((a, b) => a - b).slice(1, -1))
}

// ratings: [{ round, timestamp, ratings: { skillId: 1–5 | null } }] (verified answers)
// rubricConfig: RUBRIC_CONFIG from src/config/seraRubric.js
// → { skills: { id: 0–100 | null }, evidence: { id: { answers, rounds } }, rounds: { id: 0–100 | null }, overall: 0–100 | null, band }
export function scoreFromRatings(ratings, rubricConfig) {
  const { skills, minRatedAnswersPerRound, minSkillsForOverall, trimFrom } = rubricConfig

  const skillScores = {}
  const evidence = {}
  for (const skill of skills) {
    const rated = ratings.filter((a) => valid(a.ratings?.[skill.id]))
    evidence[skill.id] = { answers: rated.length, rounds: new Set(rated.map((a) => a.round)).size }
    const values = rated.map((a) => a.ratings[skill.id])
    const avg = trimmedMean(values, trimFrom)
    skillScores[skill.id] = avg === null ? null : ratingToScore(avg)
  }

  const roundScores = {}
  for (const id of [...new Set(ratings.map((a) => a.round))]) {
    const perAnswer = ratings
      .filter((a) => a.round === id)
      .map((a) => mean(Object.values(a.ratings ?? {}).filter(valid)))
      .filter((v) => v !== null)
    roundScores[id] = perAnswer.length >= minRatedAnswersPerRound ? ratingToScore(trimmedMean(perAnswer, trimFrom)) : null
  }

  const scored = skills.filter((s) => skillScores[s.id] !== null)
  let overall = null
  if (scored.length >= minSkillsForOverall) {
    const weight = scored.reduce((s, sk) => s + sk.weight, 0)
    overall = Math.round(scored.reduce((s, sk) => s + skillScores[sk.id] * sk.weight, 0) / weight)
  }

  return { skills: skillScores, evidence, rounds: roundScores, overall, band: bandFor(overall) }
}
