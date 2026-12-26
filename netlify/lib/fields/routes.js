// Spec 0020: every route that writes, and the form schema its typed fields go through. A route with no typed
// field (a file upload, an id, a switch) names why instead. server/frontendContract.test.js fails when a write
// route is missing here, so a new form cannot ship without a decision about its fields.
//
// Keys are `METHOD path`, with `:uuid`, `:ref` and `:slug` standing for the parts a route pattern captures.
// A schema here is the one the route parses its body with (routes import the same object from forms.js). A
// `none` entry is a route with no typed field, or one that checks a single value through a kind inside a helper
// (named in the reason). Routes do not look their schema up in this map: it records the decision and the
// contract test keeps it complete.
import {
  applicationMoveForm,
  applyForm,
  availabilityForm,
  builderForm,
  contactForm,
  employerForm,
  engagementForm,
  jobForm,
  noteForm,
  partnerForm,
  profileForm,
  reasonForm,
  seraLoginForm,
  shortlistForm,
  signInForm,
} from './forms.js'

const none = (why) => ({ none: why })

export const ROUTE_FORMS = {
  // ---------- marketplace: sign in and account ----------
  'POST /api/marketplace/auth/google': none('Google proves the identity; nothing is typed'),
  'POST /api/marketplace/auth/phone': none('the phone goes through the indianMobile kind in normaliseIndianPhone (users.js)'),
  'POST /api/marketplace/auth/demo': none('a fixed demo account, no typed fields'),
  'POST /api/marketplace/auth/email': signInForm,
  'POST /api/marketplace/me/google': none('links the Google identity; nothing is typed'),
  'POST /api/marketplace/auth/signout': none('no body'),
  'PUT /api/marketplace/me/profile': profileForm,
  'PUT /api/marketplace/me/availability': availabilityForm,
  'PUT /api/marketplace/me/consents': none('consent switches and the consent version'),
  'PUT /api/marketplace/me/resume': none('a PDF file; its size and type are checked'),
  'DELETE /api/marketplace/me/resume': none('no body'),
  'POST /api/marketplace/me/assessment': none('answers are checked by readAnswers, with the contact check (AC-9)'),
  // ---------- marketplace: jobs and applying ----------
  'POST /api/marketplace/jobs/:slug/apply': applyForm,
  'PUT /api/marketplace/feed-saves/:uuid': none('saves a feed job by id'),
  'DELETE /api/marketplace/feed-saves/:uuid': none('no body'),
  'POST /api/marketplace/feed-jobs/:uuid/apply': none('a PDF CV; its size and type are checked'),
  // ---------- marketplace: HR ----------
  'POST /api/marketplace/hr/jobs': jobForm,
  'PATCH /api/marketplace/hr/jobs/:ref': jobForm,
  'POST /api/marketplace/hr/jobs/import': none('each row goes through jobForm in validateRows (AC-13)'),
  'POST /api/marketplace/hr/jobs/:ref/status': reasonForm(500),
  'POST /api/marketplace/hr/jobs/:ref/shortlist': shortlistForm,
  'POST /api/marketplace/hr/intake/draft': none('JD source text or file, size limits only; the drafted fields are checked on save (AC-13)'),
  'POST /api/marketplace/hr/lists/cities': none('label goes through newTagLabel(city) and state through canonicalState'),
  'PATCH /api/marketplace/hr/lists/:uuid': none('the new name goes through newTagLabel, which uses the skillName or cityName kind'),
  'POST /api/marketplace/hr/lists/:uuid/merge': none('merges into an existing tag by id; its label is checked with newTagLabel'),
  'POST /api/marketplace/hr/team': none('the email goes through normaliseEmail (the email kind) and the cached domain check'),
  'DELETE /api/marketplace/hr/team/:uuid': none('no body'),
  'PATCH /api/marketplace/hr/applications/:uuid': applicationMoveForm,
  'POST /api/marketplace/hr/applications/:uuid/status': applicationMoveForm,
  'POST /api/marketplace/hr/employer-requests/:uuid/status': reasonForm(500),
  'POST /api/marketplace/hr/engagements': engagementForm,
  'PATCH /api/marketplace/hr/engagements/:uuid': engagementForm,
  'POST /api/marketplace/hr/engagements/:uuid/status': reasonForm(2000),
  'POST /api/marketplace/hr/engagements/:uuid/payment': reasonForm(2000),
  'POST /api/marketplace/hr/notes': noteForm,
  'POST /api/marketplace/hr/alerts/subscribe': none('a browser push subscription, checked by addDevice'),
  'POST /api/marketplace/hr/alerts/unsubscribe': none('a push endpoint'),
  'POST /api/marketplace/hr/alerts/test': none('no body'),
  // ---------- marketplace: businesses ----------
  'POST /api/marketplace/me/business': employerForm,
  'PUT /api/marketplace/me/business': employerForm,
  'POST /api/marketplace/me/requirements/draft': none('JD source text or file, size limits only (AC-13)'),
  'POST /api/marketplace/me/requirements': jobForm,
  'POST /api/marketplace/me/business/team': none('the email goes through normaliseEmail (the email kind) and the cached domain check'),
  'DELETE /api/marketplace/me/business/team/:uuid': none('no body'),
  'POST /api/marketplace/me/talent/intro': none('two ids'),
  // ---------- website forms (/.netlify/functions/<name>) ----------
  'POST send-otp': none('the phone goes through the indianMobile kind'),
  'POST verify-otp': none('formData goes through builderForm or partnerForm (applicationFormFor)'),
  'POST check-application': none('formData goes through builderForm or partnerForm (applicationFormFor)'),
  'POST check-phone': none('the phone goes through the indianMobile kind in tenDigits (formPhones.js)'),
  'POST send-contact': contactForm,
  'POST r2-create-upload': none('file name, size and type for a signed upload link'),
  // ---------- Meet Sera sign in ----------
  'POST /api/sera/login': seraLoginForm,
  'POST /api/sera/demo-login': seraLoginForm,
  'POST /api/sera/phone-login': none('the phone goes through the indianMobile kind in isValidPhone (seraLogin)'),
  'POST /api/sera/member-login': none('the person comes from the site session; only a route and a code are sent'),
  'POST /api/sera/student-code/check': none('looks the code up; an unknown shape is simply not found'),
}

/** The application form schemas verify-otp and check-application choose between. */
export const APPLICATION_FORMS = { builder: builderForm, partner: partnerForm }
