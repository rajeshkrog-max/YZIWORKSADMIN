// Retell dynamic variables for each round's agent. Pure: no env, no network.
// The exact lists per agent are in docs/sera-interview-contract.md.
import { cleanFirstName } from './cleanFirstName.js'
import { getChosenOffer } from '../../../src/shared/seraSession.js'
import { describeLevel } from '../seraResume/profile.js'

export const CALL_ROUNDS = ['screening', 'hr', 'final']

// 6, 8 → "₹6–8 LPA"
export const formatCtcRange = (min, max) => (Number.isFinite(min) && Number.isFinite(max) ? `₹${min}–${max} LPA` : 'as stated in the job listing') // a practice job (spec 0016) has no range

// session: src/shared/seraSession.js. round: 'screening' | 'hr' | 'final'.
// Every value is a string (Retell substitutes them as text).
export function buildCallVariables(session, round) {
  if (!CALL_ROUNDS.includes(round)) throw new Error(`Unknown Sera round "${round}"`)
  const first_name = cleanFirstName(session?.firstName) || 'there'
  // From the resume check (netlify/lib/seraResume/profile.js); empty for sessions read before it existed.
  const resume = {
    resume_brief: session?.resume?.brief ?? '',
    experience_level: describeLevel(session?.resume),
  }

  if (round === 'screening') {
    return {
      first_name,
      field: session?.resume?.field ?? '',
      resume_highlight: session?.resume?.highlight ?? '',
      ...resume,
    }
  }

  const offer = getChosenOffer(session)
  if (!offer) throw new Error(`Sera ${round} round needs the chosen offer — none on the session`)

  const hr = {
    first_name,
    company: offer.company,
    city: offer.city,
    work_mode: offer.workMode,
    role: offer.role,
    ctc_range: formatCtcRange(offer.ctcMinLpa, offer.ctcMaxLpa),
    requirements: offer.skills.join(', '),
    screening_summary: session?.summaries?.screening ?? '',
    ...resume,
  }
  if (round === 'hr') return hr

  return {
    ...hr,
    hr_summary: session?.summaries?.hr ?? '',
    final_twist: offer.finalTwist,
  }
}
