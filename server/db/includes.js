// The relations each projection in netlify/lib/marketplace/projections.js needs (spec 0006, AC-12).
// Load a row with the matching include before projecting it; a missing relation makes a projection
// deny (for example no consents loaded means "not matchable").

const ACTIVE = { where: { withdrawnAt: null } }

/** A candidate's user with the consents that decide whether they are matchable. */
export const CANDIDATE_USER_INCLUDE = { consents: ACTIVE, guardianConsents: ACTIVE }

export const PROFILE_INCLUDE = { user: { include: CANDIDATE_USER_INCLUDE }, cityTag: true, tags: { include: { tag: true } } }

export const EMPLOYER_INCLUDE = { industryTag: true, cityTag: true }

export const OPPORTUNITY_INCLUDE = {
  employer: { include: EMPLOYER_INCLUDE },
  engagementTypeTag: true,
  cityTag: true,
  tags: { include: { tag: true } },
}

export const APPLICATION_INCLUDE = {
  opportunity: { include: OPPORTUNITY_INCLUDE },
  candidateProfile: { include: PROFILE_INCLUDE },
}
