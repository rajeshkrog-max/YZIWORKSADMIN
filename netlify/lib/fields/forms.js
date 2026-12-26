// Form schemas (spec 0020, Field inventory). Each composes field kinds; the browser and the server use the same one.
// Keys are the request body keys the page already sends. Codes map a key to the field code the page already reads.
// Limits: where a server module already allowed more for stored text, that larger limit is kept here.
import * as z from 'zod'
import { PAY_UNITS, PROFILE_LIMITS, WORK_MODES } from '../marketplace/profileRules.js'
import {
  DATE_RANGES,
  accessCode,
  cityName,
  count,
  email,
  indianMobile,
  isoDateTime,
  freeText,
  link,
  orgText,
  isoDate,
  oneOf,
  optional,
  paise,
  personName,
  pinCode,
  rupees,
  skillName,
  tagId,
  tagIds,
} from './kinds.js'
import { withRules } from './parseForm.js'

const AVAILABILITY = ['available_now', 'available_from', 'not_available']
const availableFrom = isoDate(DATE_RANGES.todayToYears(1, 'available from date'))

// ---------- candidate ----------

export const profileForm = withRules(
  z.object({
    name: optional(personName),
    headline: optional(freeText(PROFILE_LIMITS.headline)),
    about: optional(freeText(PROFILE_LIMITS.about)),
    birthDate: optional(isoDate(DATE_RANGES.birthDate)),
    hoursPerWeek: optional(count(...PROFILE_LIMITS.hoursPerWeek)),
    expectedPayPaise: optional(paise),
    expectedPayUnit: optional(oneOf(PAY_UNITS)),
    workMode: optional(oneOf(WORK_MODES)),
    availability: optional(oneOf(AVAILABILITY)),
    availableFrom: optional(availableFrom),
    cityTagId: optional(tagId),
    pinCode: optional(pinCode),
    skillTagIds: optional(tagIds(PROFILE_LIMITS.skills)),
    engagementTypeTagIds: optional(tagIds(PROFILE_LIMITS.engagementTypes)),
    newSkills: optional(z.array(skillName, { error: 'Please type skill names' }).max(5, 'Please add at most 5 new skills at a time')),
    newCity: optional(cityName),
  }),
  {
    codes: {
      birthDate: 'birth_date',
      hoursPerWeek: 'hours_per_week',
      expectedPayPaise: 'expected_pay',
      expectedPayUnit: 'expected_pay',
      workMode: 'work_mode',
      availableFrom: 'available_from',
      cityTagId: 'city',
      pinCode: 'pin_code',
      newCity: 'city',
      skillTagIds: 'skills',
      newSkills: 'skills',
      engagementTypeTagIds: 'engagement_type',
    },
  },
)

/** The profile page's own keys (pay typed in whole rupees, multiplied by 100 before sending). */
export const profileScreen = withRules(
  z.object({
    // Optional, as on the server: an account with no name yet can still save other changes.
    name: optional(personName),
    birthDate: optional(isoDate(DATE_RANGES.birthDate)),
    headline: optional(freeText(PROFILE_LIMITS.headline)),
    about: optional(freeText(PROFILE_LIMITS.about)),
    availableFrom: optional(availableFrom),
    hoursPerWeek: optional(count(...PROFILE_LIMITS.hoursPerWeek)),
    expectedPay: optional(rupees),
    pinCode: optional(pinCode),
    newCity: optional(cityName),
  }),
  {
    rules: [
      {
        fields: ['expectedPay', 'expectedPayUnit'],
        check: (v) => (v.expectedPay != null && !v.expectedPayUnit ? { key: 'expectedPay', message: 'Please also choose what the pay is per' } : null),
      },
    ],
  },
)

export const availabilityForm = withRules(
  z.object({ availability: optional(oneOf(AVAILABILITY)), availableFrom: optional(availableFrom) }),
  { codes: { availableFrom: 'available_from' } },
)

// ---------- sign in ----------

/** Marketplace sign in with a typed email (server: name stays optional, as today). */
export const signInForm = z.object({ email, name: optional(personName), phone: indianMobile })
/** The sign in page: a new account needs a name and an email (keys picked per step). */
export const signInScreen = z.object({ phone: indianMobile, name: personName, email })
export const phoneForm = z.object({ phone: indianMobile })

// ---------- tags typed by a person (AC-5) ----------

/** A new skill or city name → { ok: true, label } | { ok: false, message }. */
export function newTagLabel(kind, name) {
  const r = (kind === 'city' ? cityName : skillName).safeParse(name ?? '')
  return r.success ? { ok: true, label: r.data } : { ok: false, message: r.error.issues[0]?.message ?? 'Please check this name' }
}

// ---------- HR jobs (spec 0007, 0009; limits from server/db/jobs.js) ----------

const DURATION_UNITS = ['day', 'week', 'month', 'year']
const jobDate = (what) => isoDate(DATE_RANGES.todayToYears(2, what))
const payPair = (lo, hi) => ({
  fields: [lo, hi],
  check: (v) => (v[lo] != null && v[hi] != null && Number(v[lo]) > Number(v[hi]) ? { key: lo, message: 'Pay from cannot be more than pay to' } : null),
})
const applyByRule = (applyBy, start) => ({
  fields: [applyBy, start],
  check: (v) => (v[applyBy] && v[start] && v[applyBy] > v[start] ? { key: applyBy, message: 'Apply by must be on or before the start date' } : null),
})
const JOB_TEXT = {
  title: orgText(120),
  companyName: orgText(120),
  description: freeText(10000),
  responsibilities: freeText(5000),
  qualifications: freeText(5000),
  workHours: freeText(500),
  perks: freeText(500),
}

export const jobForm = withRules(
  z.object({
    title: JOB_TEXT.title,
    companyName: optional(JOB_TEXT.companyName),
    description: JOB_TEXT.description,
    responsibilities: optional(JOB_TEXT.responsibilities),
    qualifications: optional(JOB_TEXT.qualifications),
    workHours: optional(JOB_TEXT.workHours),
    perks: optional(JOB_TEXT.perks),
    workMode: oneOf(WORK_MODES),
    pinCode: optional(pinCode),
    payMinPaise: optional(paise),
    payMaxPaise: optional(paise),
    payUnit: optional(oneOf(PAY_UNITS)),
    openings: optional(count(1, 1000)),
    experienceMinYears: optional(count(0, 50)),
    durationValue: optional(count(1, 60)),
    durationUnit: optional(oneOf(DURATION_UNITS)),
    startDate: optional(jobDate('start date')),
    applyBy: optional(jobDate('apply by date')),
    newSkills: optional(z.array(skillName, { error: 'Please type skill names' })),
    newCities: optional(z.array(cityName, { error: 'Please type a city' })),
  }),
  {
    codes: { companyName: 'company_name', workMode: 'work_mode', pinCode: 'pin_code', payUnit: 'pay_unit', durationUnit: 'duration_unit', startDate: 'start_date', applyBy: 'apply_by', newSkills: 'new_skills', newCities: 'new_cities' },
    rules: [payPair('payMinPaise', 'payMaxPaise'), applyByRule('applyBy', 'startDate')],
  },
)

/** The job editor's own keys (pay typed in whole rupees). */
export const jobScreen = withRules(
  z.object({
    title: JOB_TEXT.title,
    companyName: optional(JOB_TEXT.companyName),
    description: JOB_TEXT.description,
    responsibilities: optional(JOB_TEXT.responsibilities),
    qualifications: optional(JOB_TEXT.qualifications),
    workHours: optional(JOB_TEXT.workHours),
    perks: optional(JOB_TEXT.perks),
    payMin: optional(rupees),
    payMax: optional(rupees),
    pinCode: optional(pinCode),
    openings: optional(count(1, 1000)),
    experienceMinYears: optional(count(0, 50)),
    durationValue: optional(count(1, 60)),
    startDate: optional(jobDate('start date')),
    applyBy: optional(jobDate('apply by date')),
  }),
  { rules: [payPair('payMin', 'payMax'), applyByRule('applyBy', 'startDate')] },
)

/** A new employer typed on a job or the employer picker. */
export const employerForm = withRules(
  z.object({
    name: orgText(120),
    contactName: optional(personName),
    contactPhone: optional(indianMobile),
    website: optional(link(200)),
  }),
  { codes: { name: 'company_name', contactName: 'contact_name', contactPhone: 'contact_phone' } },
)

// ---------- notes, reasons, engagements (HR and candidate actions) ----------

/** A reason typed with a status change (job, employer 500; application, engagement 2000). */
export const reasonForm = (max) => z.object({ reason: optional(freeText(max)) })
/** HR moving an application: reason and interview time (from now to a year ahead). */
export const applicationMoveForm = withRules(z.object({ reason: optional(freeText(2000)), interviewAt: optional(isoDateTime(1)) }), { codes: { interviewAt: 'interview_at' } })
export const noteForm = z.object({ body: freeText(2000) })
/** The note a candidate adds when applying. */
export const applyForm = z.object({ note: optional(freeText(1000)) })
export const shortlistForm = withRules(z.object({ matchReason: optional(freeText(2000)) }), { codes: { matchReason: 'match_reason' } })
const engagementDate = isoDate(DATE_RANGES.engagement)
export const engagementForm = withRules(
  z.object({ agreedPayPaise: optional(paise), startDate: optional(engagementDate), endDate: optional(engagementDate) }),
  {
    codes: { agreedPayPaise: 'agreed_pay_paise', startDate: 'start_date', endDate: 'end_date' },
    rules: [{ fields: ['startDate', 'endDate'], check: (v) => (v.startDate && v.endDate && v.endDate < v.startDate ? { key: 'endDate', message: 'The end date cannot be before the start date' } : null) }],
  },
)

/** The engagement editor's own keys (pay in whole rupees). */
export const engagementScreen = withRules(
  z.object({ pay: optional(rupees), start: optional(engagementDate), end: optional(engagementDate) }),
  { rules: [{ fields: ['start', 'end'], check: (v) => (v.start && v.end && v.end < v.start ? { key: 'end', message: 'The end date cannot be before the start date' } : null) }] },
)

// ---------- website forms (Early Builders, Early Partners, contact; spec 0020 AC-15) ----------
// Every field is optional here: these handlers never refused a blank field before, and the rules do not
// change what is required (the forms keep their own "Required" checks). Selects keep their existing checks.

export const builderForm = z.object({
  firstName: optional(personName),
  lastName: optional(personName),
  age: optional(count(14, 100, { range: 'Please enter an age from 14 to 100' })),
  email: optional(email),
  phone: optional(indianMobile),
  role: optional(orgText(120)),
  otherRole: optional(orgText(120)),
  otherField: optional(orgText(120)),
  otherQualification: optional(orgText(120)),
  otherSource: optional(orgText(120)),
  about: optional(freeText(2000)),
})

export const partnerForm = z.object({
  fullName: optional(personName),
  role: optional(orgText(120)),
  businessName: optional(orgText(120)),
  otherIndustry: optional(orgText(120)),
  otherSource: optional(orgText(120)),
  city: optional(cityName),
  email: optional(email),
  phone: optional(indianMobile),
  years: optional(count(0, 100, { range: 'Please enter years from 0 to 100' })),
  talentNeed: optional(freeText(2000)),
  anythingElse: optional(freeText(2000)),
})

export const contactForm = z.object({
  name: optional(personName),
  email: optional(email),
  phone: optional(indianMobile),
  subject: optional(orgText(150)),
  message: optional(freeText(2000)),
})

/** The application form schema for a formType, or null. */
export const applicationFormFor = (formType) => (formType === 'builder' ? builderForm : formType === 'partner' ? partnerForm : null)

// ---------- Meet Sera login (AC-15) ----------

/** The typed login: name, email, WhatsApp, student or demo code. Google identities are not typed, so not checked. */
export const seraLoginForm = withRules(
  z.object({ name: optional(personName), email: optional(email), phone: optional(indianMobile), studentCode: optional(accessCode), code: optional(accessCode) }),
  { codes: { studentCode: 'student_code' } },
)
