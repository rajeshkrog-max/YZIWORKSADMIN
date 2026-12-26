// A candidate's own profile, its readiness and its consents (spec 0008, AC-7 to AC-11, AC-13).
// The ready rule lives in netlify/lib/marketplace/profileRules.js; this file loads what it needs and
// writes the profile, its tags and the consents in one transaction, logging every change.
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { PROFILE_CONSENT_VERSION } from '../../netlify/lib/marketplace/consentText.js'
import { PROFILE_LIMITS, currentProfileConsent, profileMissing, readProfileInput } from '../../netlify/lib/marketplace/profileRules.js'
import { profileForm } from '../../netlify/lib/fields/forms.js'
import { marketplaceFields } from '../fieldRules.js'
import { actorOf, logChanges, logCreate } from './activity.js'
import { MarketplaceError, StaleVersionError, forbidden, invalid, isUniqueViolation, notFound, unprocessable } from './errors.js'
import { CANDIDATE_USER_INCLUDE } from './includes.js'
import { userMeetsAgeRuleNow } from './profiles.js'
import { dateColumn, inTransaction, requireVersion, scalarsOf } from './shared.js'
import { assertTag, assertTags, newTagNames, tagsFromNames } from './tags.js'
import { validatePinWithCity } from './locations.js'

const RELOAD_FOR_CITY = () => new MarketplaceError(422, { error: 'invalid', field: 'new_cities', message: 'Please reload the page and try again.' })

const PROFILE_TAG_KINDS = ['engagement_type', 'skill']
/** A user with what readiness and the profile page need. */
export const OWN_USER_INCLUDE = {
  ...CANDIDATE_USER_INCLUDE,
  candidateProfile: { include: { cityTag: true, tags: { include: { tag: true } }, resumeFile: true } },
}

const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null)

/** Is this user (loaded with OWN_USER_INCLUDE) ready to apply? → { ready, missing } (AC-11). */
export async function readinessOf(user, { today = indiaToday(), listSessions } = {}) {
  const profile = user.candidateProfile
  const missing = profileMissing({
    user,
    agePass: await userMeetsAgeRuleNow(user, { today, listSessions }),
    profile,
    engagementTypeCount: (profile?.tags ?? []).filter((t) => t.tag?.kind === 'engagement_type' && t.tag.active).length,
    consents: user.consents,
  })
  return { ready: missing.length === 0, missing }
}

function consentOut(c) {
  return { purpose: c.purpose, policyVersion: c.policyVersion, grantedAt: c.grantedAt, current: c.policyVersion === PROFILE_CONSENT_VERSION || c.purpose !== 'profile_processing' }
}

/** The profile page's data (GET me/profile). */
export async function ownProfileView(user, opts) {
  const p = user.candidateProfile
  const { ready, missing } = await readinessOf(user, opts)
  const tags = (kind) => (p?.tags ?? []).filter((t) => t.tag?.kind === kind).map((t) => ({ id: t.tag.id, slug: t.tag.slug, label: t.tag.label }))
  return {
    profile: p
      ? {
          headline: p.headline,
          about: p.about,
          city: p.cityTag ? { id: p.cityTag.id, slug: p.cityTag.slug, label: p.cityTag.label, state: p.cityTag.state ?? null } : null,
          pinCode: p.pinCode ?? null,
          workMode: p.workMode,
          engagementTypes: tags('engagement_type'),
          skills: tags('skill'),
          availability: p.availability,
          availableFrom: iso(p.availableFrom),
          hoursPerWeek: p.hoursPerWeek,
          expectedPayPaise: p.expectedPayPaise,
          expectedPayUnit: p.expectedPayUnit,
        }
      : null,
    version: p?.version ?? null,
    user: { name: user.name ?? '', birthDate: iso(user.birthDate) },
    consents: (user.consents ?? []).filter((c) => !c.withdrawnAt).map(consentOut),
    resume: p?.resumeFile && !p.resumeFile.deletedAt ? { sizeBytes: p.resumeFile.sizeBytes, uploadedAt: p.resumeFile.createdAt, fileName: p.resumeFile.originalName } : null,
    ready,
    missing,
  }
}

async function loadOwn(db, viewer) {
  if (!viewer?.userId) throw forbidden()
  const user = await db.user.findUnique({ where: { id: viewer.userId }, include: OWN_USER_INCLUDE })
  if (!user || user.erasedAt) throw notFound()
  return user
}

export async function getOwnProfile(prisma, viewer, opts = {}) {
  return ownProfileView(await loadOwn(prisma, viewer), opts)
}

/** Withdraw the active row of `purpose` (if any) and add a new one at `version`, logged (AC-7). */
async function grantFresh(tx, viewer, userId, purpose, version) {
  const active = await tx.consent.findFirst({ where: { userId, purpose, withdrawnAt: null } })
  if (active) {
    const after = await tx.consent.update({ where: { id: active.id }, data: { withdrawnAt: new Date() } })
    await logChanges(tx, { actor: actorOf(viewer), entityType: 'consent', entityId: active.id, before: active, after })
  }
  const row = await tx.consent.create({ data: { userId, purpose, policyVersion: version } })
  await logCreate(tx, { actor: actorOf(viewer), entityType: 'consent', entityId: row.id })
  return row
}

/**
 * Create or update the viewer's profile (AC-10, AC-11). A save needs a name, the age rule, and the
 * current profile consent (given now with `consentProfile`, or held already). Other items may be
 * missing; the answer then says the profile is not ready.
 */
export async function saveProfile(prisma, viewer, body, { today = indiaToday(), listSessions } = {}) {
  const parsed = readProfileInput(body)
  if (!parsed.ok) throw invalid(parsed.field)
  const input = parsed.value
  // Spec 0011 AC-3: typed cities are no longer accepted; an old page left open gets a reload message.
  if (typeof body?.newCity === 'string' && body.newCity.trim()) throw RELOAD_FOR_CITY()
  const typed = newTagNames({ newCities: [], newSkills: body?.newSkills })
  try {
    await inTransaction(prisma, async (tx) => {
      let user = await loadOwn(tx, viewer)
      if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
      const before = user.candidateProfile
      if (before) requireVersion(body?.version)
      // Spec 0020 (AC-1, AC-12): the shared field rules; a stored value sent back unchanged still passes.
      // availableFrom counts only with 'available_from', as readProfileInput treats it.
      marketplaceFields(profileForm, { ...body, availableFrom: body?.availability === 'available_from' ? body.availableFrom : null }, {
        today,
        before: {
          name: user.name,
          birthDate: iso(user.birthDate),
          headline: before?.headline,
          about: before?.about,
          hoursPerWeek: before?.hoursPerWeek,
          expectedPayPaise: before?.expectedPayPaise,
          expectedPayUnit: before?.expectedPayUnit,
          workMode: before?.workMode,
          availability: before?.availability,
          availableFrom: iso(before?.availableFrom),
          cityTagId: before?.cityTagId,
          pinCode: before?.pinCode,
        },
      })

      // Consent first: without it nothing is written (AC-7, AC-8).
      const hasCurrent = Boolean(currentProfileConsent(user.consents))
      if (!hasCurrent && !input.consentProfile) throw unprocessable('consent_required')

      // Name and birth date live on the user (AC-10: birth date only while empty).
      if (!input.name) throw invalid('name')
      const userData = {}
      if (input.name !== (user.name ?? '')) userData.name = input.name
      if (input.birthDate) {
        if (user.birthDate) {
          if (iso(user.birthDate) !== input.birthDate) throw invalid('birth_date')
        } else {
          const d = dateColumn(input.birthDate, 'birth_date')
          const day = d.toISOString().slice(0, 10)
          if (day > today || day < '1900-01-01') throw invalid('birth_date')
          userData.birthDate = d
        }
      }
      if (Object.keys(userData).length) {
        const after = await tx.user.update({ where: { id: user.id }, data: userData, include: OWN_USER_INCLUDE })
        await logChanges(tx, { actor: actorOf(viewer), entityType: 'user', entityId: user.id, before: scalarsOf(user), after: scalarsOf(after) })
        user = after
      }
      if (!(await userMeetsAgeRuleNow(user, { today, listSessions }))) {
        throw user.birthDate ? unprocessable('age_rule') : invalid('birth_date')
      }

      if (!hasCurrent) {
        await grantFresh(tx, viewer, user.id, 'profile_processing', PROFILE_CONSENT_VERSION)
        if (input.consentShare) await grantFresh(tx, viewer, user.id, 'share_with_employers', PROFILE_CONSENT_VERSION)
      }

      const cityTag = await assertTag(tx, input.cityTagId, 'city', 'city')
      await assertTags(tx, input.engagementTypeTagIds, 'engagement_type', 'engagement_type')
      await assertTags(tx, input.skillTagIds, 'skill', 'skills')
      const pinCode = await validatePinWithCity(tx, { pinCode: input.pinCode, cityTag, cityField: 'city' })
      if (typed.newSkills.length) {
        const made = await tagsFromNames(tx, viewer, 'skill', typed.newSkills, 'profile')
        input.skillTagIds = [...new Set([...input.skillTagIds, ...made.map((t) => t.id)])]
        if (input.skillTagIds.length > PROFILE_LIMITS.skills) throw invalid('skills')
      }

      const data = {
        headline: input.headline,
        about: input.about,
        cityTagId: input.cityTagId,
        pinCode,
        workMode: input.workMode,
        availability: input.availability,
        availableFrom: input.availableFrom ? dateColumn(input.availableFrom, 'available_from') : null,
        hoursPerWeek: input.hoursPerWeek,
        expectedPayPaise: input.expectedPayPaise,
        expectedPayUnit: input.expectedPayUnit,
      }
      const availabilityChanged =
        !before ||
        before.availability !== data.availability ||
        iso(before.availableFrom) !== input.availableFrom ||
        before.hoursPerWeek !== data.hoursPerWeek
      if (availabilityChanged) data.availabilityUpdatedAt = new Date()

      let profileId
      if (!before) {
        const created = await tx.candidateProfile.create({ data: { userId: user.id, ...data } })
        await logCreate(tx, { actor: actorOf(viewer), entityType: 'candidate_profile', entityId: created.id })
        profileId = created.id
      } else {
        // Every save adds 1 to the version, also when only tags, name or birth date changed (AC-10).
        const { count } = await tx.candidateProfile.updateMany({
          where: { id: before.id, version: requireVersion(body.version) },
          data: { ...data, version: { increment: 1 } },
        })
        if (count === 0) throw new StaleVersionError()
        const after = await tx.candidateProfile.findUnique({ where: { id: before.id } })
        await logChanges(tx, { actor: actorOf(viewer), entityType: 'candidate_profile', entityId: before.id, before: scalarsOf(before), after: scalarsOf(after) })
        profileId = before.id
      }

      await tx.profileTag.deleteMany({ where: { profileId, tag: { kind: { in: PROFILE_TAG_KINDS } } } })
      const tagIds = [...input.engagementTypeTagIds, ...input.skillTagIds]
      if (tagIds.length) await tx.profileTag.createMany({ data: tagIds.map((tagId) => ({ profileId, tagId })) })
    })
  } catch (err) {
    // Two first saves at once: the loser hits the unique user_id (AC-10).
    if (isUniqueViolation(err)) throw new StaleVersionError()
    throw err
  }
  return getOwnProfile(prisma, viewer, { today, listSessions })
}

const SWITCHABLE = ['profile_processing', 'share_with_employers']

/**
 * The Privacy block's switches (AC-8). Turning profile consent on grants the current wording; off
 * withdraws both consents. Sharing needs the current profile consent.
 */
export async function setConsent(prisma, viewer, { purpose, granted }, opts = {}) {
  if (!SWITCHABLE.includes(purpose)) throw invalid('purpose')
  if (typeof granted !== 'boolean') throw invalid('granted')
  await inTransaction(prisma, async (tx) => {
    const user = await loadOwn(tx, viewer)
    if (user.erasureRequestedAt) throw unprocessable('erasure_pending')
    const active = (p) => (user.consents ?? []).find((c) => c.purpose === p && !c.withdrawnAt)
    if (granted) {
      if (purpose === 'share_with_employers' && !currentProfileConsent(user.consents)) throw unprocessable('consent_required')
      const now = active(purpose)
      if (now && now.policyVersion === PROFILE_CONSENT_VERSION) return
      await grantFresh(tx, viewer, user.id, purpose, PROFILE_CONSENT_VERSION)
      return
    }
    const off = purpose === 'profile_processing' ? SWITCHABLE : [purpose]
    for (const p of off) {
      const row = active(p)
      if (!row) continue
      const after = await tx.consent.update({ where: { id: row.id }, data: { withdrawnAt: new Date() } })
      await logChanges(tx, { actor: actorOf(viewer), entityType: 'consent', entityId: row.id, before: row, after })
    }
  })
  return getOwnProfile(prisma, viewer, opts)
}

/** For apply (AC-13): 422 profile_required with the missing list when the user is not ready. */
export async function assertReady(tx, userId, opts) {
  const user = await tx.user.findUnique({ where: { id: userId }, include: OWN_USER_INCLUDE })
  if (!user) throw notFound()
  const { ready, missing } = await readinessOf(user, opts)
  if (!ready) throw new MarketplaceError(422, { error: 'profile_required', missing })
  return user
}
