// The one shape the public job board sends, for guests and signed in people alike (spec 0007, API
// surface). Pure. Guests' rows come from the view public_jobs (already masked); signed in people's come
// from projectOpportunity. Neither carries a switch, status, employer id or HR field (AC-12).
import { opportunitySlug } from './slug.js'

const dateOnly = (v) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10))
const iso = (v) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v))
const num = (v) => (v == null ? null : Number(v))

function pay(min, max, unit) {
  if (min == null && max == null) return null
  return { minPaise: num(min), maxPaise: num(max), unit: unit ?? null }
}

/** A row of public_jobs (snake case, as $queryRaw returns it) plus `expired`, as the API sends it. */
export function jobFromView(r, { detail = false } = {}) {
  const card = {
    ref: Number(r.ref),
    slug: opportunitySlug(r.title, r.city_label),
    title: r.title,
    company: r.company,
    engagementType: { slug: r.engagement_type_slug, label: r.engagement_type_label },
    city: r.city_label ?? null,
    workMode: r.work_mode,
    pay: pay(r.pay_min_paise, r.pay_max_paise, r.pay_unit),
    startDate: dateOnly(r.start_date),
    applyBy: dateOnly(r.apply_by),
    publishedAt: iso(r.published_at),
    expired: Boolean(r.expired),
  }
  if (!detail) return card
  return {
    ...card,
    description: r.description,
    responsibilities: r.responsibilities ?? null,
    qualifications: r.qualifications ?? null,
    workHours: r.work_hours ?? null,
    perks: r.perks ?? null,
    openings: num(r.openings),
    durationValue: num(r.duration_value),
    durationUnit: r.duration_unit ?? null,
    experienceMinYears: num(r.experience_min_years),
    skills: Array.isArray(r.skills) ? r.skills : [],
    canApply: !r.expired,
  }
}

/** projectOpportunity's signed in view, as the API sends it. */
export function jobFromProjection(p, { detail = false, applied = false } = {}) {
  const card = {
    ref: p.ref,
    slug: p.slug,
    title: p.title,
    company: p.company ?? p.companyName, // HR and admins see the companyName column, not company
    engagementType: p.engagementType ? { slug: p.engagementType.slug, label: p.engagementType.label } : null,
    city: p.city?.label ?? null,
    workMode: p.workMode,
    pay: pay(p.payMinPaise, p.payMaxPaise, p.payUnit),
    startDate: p.startDate ?? null,
    applyBy: p.applyBy ?? null,
    publishedAt: p.publishedAt ?? null,
    expired: Boolean(p.expired),
  }
  if (!detail) return card
  return {
    ...card,
    description: p.description,
    responsibilities: p.responsibilities ?? null,
    qualifications: p.qualifications ?? null,
    workHours: p.workHours ?? null,
    perks: p.perks ?? null,
    openings: p.openings ?? null,
    durationValue: p.durationValue ?? null,
    durationUnit: p.durationUnit ?? null,
    experienceMinYears: p.experienceMinYears ?? null,
    skills: (p.skills ?? []).map((s) => s.label),
    canApply: Boolean(p.canApply),
    applied,
  }
}
