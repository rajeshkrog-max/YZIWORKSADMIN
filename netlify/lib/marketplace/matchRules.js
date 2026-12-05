// Relevant jobs and application labels for candidates (spec 0008, AC-14, AC-17, AC-18). Pure and
// browser safe. The relevance test itself runs in SQL (server/db/matches.js); placeFits mirrors it
// here so the rule has one readable statement and a table of tests.

/** Does a job's place suit the profile (AC-14)? */
export function placeFits({ jobWorkMode, jobCityTagId }, { workMode, cityTagId }) {
  if (workMode === 'remote') return jobWorkMode === 'remote' || jobWorkMode === 'any'
  if (jobWorkMode === 'remote' || jobWorkMode === 'any') return true
  if (workMode === 'any') return true
  return Boolean(jobCityTagId) && jobCityTagId === cityTagId
}

/** "Matches: Part time, Pune, 2 skills" (AC-14). The skills part is left out at 0. */
export function matchReason({ typeLabel, jobWorkMode, cityLabel, sharedSkills = 0 }) {
  const place = jobWorkMode === 'remote' || jobWorkMode === 'any' || !cityLabel ? 'Remote' : cityLabel
  const parts = [typeLabel, place]
  if (sharedSkills > 0) parts.push(`${sharedSkills} ${sharedSkills === 1 ? 'skill' : 'skills'}`)
  return `Matches: ${parts.filter(Boolean).join(', ')}`
}

/** What a candidate reads for each application status (AC-17, AC-18). */
export const STATUS_LABELS = {
  applied: 'Applied',
  shortlisted: 'Shortlisted',
  submitted_to_employer: 'Shortlisted',
  interviewing: 'Interviewing',
  selected: 'Selected',
  rejected: 'Not selected',
  withdrawn: 'Withdrawn',
}

/** What HR reads in the status menu. */
export const HR_STATUS_LABELS = {
  applied: 'Applied',
  shortlisted: 'Shortlisted',
  submitted_to_employer: 'Sent to employer',
  interviewing: 'Interviewing',
  selected: 'Selected',
  rejected: 'Not selected',
  withdrawn: 'Withdrawn',
}

/** Moves the HR menu offers from a status (AC-18): admin moves, without employer hand off or withdraw. */
export function hrMoves(transitions, status) {
  const next = transitions?.application?.[status] ?? {}
  return Object.entries(next)
    .filter(([to, rule]) => rule.actors.includes('admin') && to !== 'submitted_to_employer' && to !== 'withdrawn')
    .map(([to]) => to)
}

/** Moves that cannot be undone ask to confirm (AC-18). */
export const FINAL_MOVES = ['selected', 'rejected']
