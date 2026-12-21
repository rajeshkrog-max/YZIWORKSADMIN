// A business reads its own JD into the requirement form (spec 0014). Same reader as HR intake (spec 0009),
// but only for an approved business, with tighter AI limits, and the answer is a form fill: it is never saved
// as a requirement, and nothing about other companies (employer match) is returned.
import { MarketplaceError, unprocessable } from './errors.js'
import { aiRunsLastHour, readJd } from './intake.js'

export const EMPLOYER_AI_RUNS_PER_HOUR = 8
export const SITE_AI_RUNS_PER_DAY = 300

const inFlight = new Map()
const DAY = 24 * 60 * 60 * 1000
const tooMany = () => new MarketplaceError(429, { error: 'rate_limited', message: 'Too many JDs read in the last hour. Please wait a little, or fill the form by hand.' })
const busy = () => new MarketplaceError(429, { error: 'busy', message: 'JD reading is very busy today. Please fill the form by hand or try again tomorrow.' })

/** → { fileId, fileName, draft (no company name), matches (kind of work, city), notes, aiOk } */
export async function draftForEmployer(prisma, viewer, upload, options = {}) {
  if (!viewer?.userId) throw new MarketplaceError(403, { error: 'forbidden' })
  if (!viewer.approvedEmployerIds?.length) throw unprocessable('employer_not_approved')
  const running = (inFlight.get(viewer.userId) ?? 0) + 1
  inFlight.set(viewer.userId, running) // reserved before the first await
  try {
    if ((await aiRunsLastHour(prisma, viewer)) + running > EMPLOYER_AI_RUNS_PER_HOUR) throw tooMany()
    if ((await prisma.activityLog.count({ where: { action: 'ai_draft', createdAt: { gte: new Date(Date.now() - DAY) } } })) >= SITE_AI_RUNS_PER_DAY) throw busy()
    const { employerMatch: _employerMatch, ...result } = await readJd(prisma, viewer, upload, options)
    const { companyName: _companyName, ...draft } = result.draft
    return { ...result, draft, matches: { typeTagId: result.matches.typeTagId, cityTagId: result.matches.cityTagId, cityNew: result.matches.cityNew } }
  } finally {
    const left = inFlight.get(viewer.userId) - 1
    if (left > 0) inFlight.set(viewer.userId, left)
    else inFlight.delete(viewer.userId)
  }
}
