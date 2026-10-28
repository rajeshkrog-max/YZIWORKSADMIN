// Sera's scoring rubric — YZI's OWN targets, judged at the candidate's level
// (fresher, early career or experienced, from the résumé: netlify/lib/seraResume/profile.js).
// Used by the browser (report page) and by the report pipeline in
// netlify/lib/seraReport/. The "expected" levels are our rubric targets, not
// data about real hires.
//
// The LLM rates each answer 1–5 per skill against these anchors; every number
// on the report is then computed in code from those ratings.
//
// Calibrated like a real interview scorecard: a 3 is ADEQUATE demonstrated
// evidence for the role at the candidate's level ("meets the bar"), a 4 is strong
// evidence (clear reasoning, a useful example or meaningful detail). A longer or
// more polished answer is not by itself a higher rating. The anchors describe a
// ~45 s spoken answer, not an essay.

export const SERA_SKILLS = [
  {
    id: 'communication',
    label: 'Communication',
    weight: 0.25,
    expected: 60,
    anchors: {
      1: 'Hard to follow; answers do not address the question.',
      2: 'Addresses the question but rambles or leaves the point unclear.',
      3: 'Clear enough to follow; the main point is there but not structured.',
      4: 'Clear and structured; leads with the point, then supports it.',
      5: 'Crisp, well structured and easy to repeat back; adapts to follow-ups.',
    },
  },
  {
    id: 'roleKnowledge',
    label: 'Role knowledge',
    weight: 0.25,
    expected: 55,
    anchors: {
      1: 'No working knowledge of the tools or tasks for this role.',
      2: 'Names tools or tasks but cannot say how they were used.',
      3: 'Describes a real task done with the tools (at work, in an internship, a project or coursework), with basic accuracy.',
      4: 'Explains how the work was done, with at least one specific detail or reason.',
      5: 'Also explains why they chose that way or an alternative; knowledge clearly beyond the basics.',
    },
  },
  {
    id: 'problemSolving',
    label: 'Problem solving',
    weight: 0.2,
    expected: 55,
    anchors: {
      1: 'Cannot describe how they would approach a problem.',
      2: 'Jumps to an answer without steps or reasons.',
      3: 'Describes a sensible first step or a simple sequence.',
      4: 'Gives clear steps and a reason for them.',
      5: 'Also mentions a constraint or risk, or how they would check the result.',
    },
  },
  {
    id: 'composure',
    label: 'Composure',
    weight: 0.15,
    expected: 60,
    anchors: {
      1: 'Freezes or cannot continue after a follow-up or a hard question.',
      2: 'Thrown for the rest of the answer; cannot get back on topic.',
      3: 'Some nerves or pauses, but recovers and stays on topic.',
      4: 'Steady under follow-ups; takes a moment and answers well.',
      5: 'Calm and in control, including on the hardest question.',
    },
  },
  {
    id: 'judgement',
    label: 'Judgement',
    weight: 0.15,
    expected: 55,
    anchors: {
      1: 'Choices described would clearly cause problems at work.',
      2: 'Reasonable intent but misses obvious priorities or people.',
      3: 'Sensible choices for simple situations.',
      4: 'Picks a sensible priority, thinks of the people involved, and says why.',
      5: 'Mature judgement; anticipates a consequence and says how they would handle it.',
    },
  },
]

// Verdict bands on the overall 0–100 score (fixed thresholds). Ready ≈ an
// average rating of 3.25 (meets the bar, with some specifics), Needs work ≈ below 2.25.
export const SCORE_BANDS = [
  { id: 'needs_work', label: 'Needs work', min: 0 },
  { id: 'getting_there', label: 'Getting there', min: 45 },
  { id: 'ready', label: 'Ready', min: 65 },
]

export const RUBRIC_CONFIG = {
  skills: SERA_SKILLS,
  bands: SCORE_BANDS,
  minRatedAnswersPerRound: 2, // fewer → the round shows "Not enough to score"
  minSkillsForOverall: 3, // fewer scored skills → no overall score
  cutShortRatio: 0.4, // a round shorter than 40% of its planned time was cut short
  minUserWordsPerRound: 15, // fewer candidate words in a round → "Not enough to score"
  trimFrom: 4, // with this many ratings or more, the single best and worst are left out
  // How much a skill score rests on: rated answers → 'limited' (1), 'moderate' (2–3), 'strong' (4+).
  evidence: { moderateFrom: 2, strongFrom: 4 },
}

// What a 3 means at each level. The report prompt uses the one for this candidate.
export const LEVEL_CALIBRATION = {
  fresher:
    'A fresher: a 3 is a clear, relevant, honest answer, and evidence can come from coursework, projects, internships or daily life. Do not expect workplace depth.',
  early:
    'Early career (1–3 years): a 3 is a relevant answer that draws on their real work so far. Credit real tasks, tools and customers they describe. Do not expect senior-level strategy.',
  experienced:
    'Experienced (3+ years): judge them against a capable person at their level, not a fresher. A 3 is a relevant answer grounded in their own work; a 4 shows how and why they did it, from that work. Credit concrete experience (tools used day to day, real customers, real escalations) as evidence even when the answer is short or not polished. Do not mark down for not using textbook frameworks.',
}

export const EVIDENCE_LABELS = { limited: 'Limited evidence', moderate: 'Moderate evidence', strong: 'Strong evidence' }

// Number of rated answers behind a skill → 'limited' | 'moderate' | 'strong' | null (no evidence).
export const evidenceFor = (answers) =>
  !answers ? null : answers >= RUBRIC_CONFIG.evidence.strongFrom ? 'strong' : answers >= RUBRIC_CONFIG.evidence.moderateFrom ? 'moderate' : 'limited'

// 1–5 rating → 0–100 score (1 = 20, 3 = 60, 5 = 100), like a percentage on a
// 5-point scorecard. Ratings never reach 0: a 1 still means the candidate answered.
export const ratingToScore = (rating) => Math.round(rating * 20)

export const bandFor = (score) =>
  score == null ? null : [...SCORE_BANDS].reverse().find((band) => score >= band.min)?.id ?? null
