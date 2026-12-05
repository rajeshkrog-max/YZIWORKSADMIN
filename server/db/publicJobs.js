// What guests read (spec 0007, AC-14 to AC-16, call 1). The ONLY guest read path for jobs: it reads the
// view public_jobs, which returns visible jobs in a public status with the company and the text already
// masked in the database. This file must never name the opportunities table or its company name column
// (server/db/publicJobs.test.js checks the source).
//
// `expired` is worked out here with a bound `today` (India time), so tests can fix the day.
// List order: live jobs first, then expired, each newest first; keyset cursor { m, e, p, id }.
// Spec 0008 adds the filters and "jobs for me" (ranked by shared skills, cursor { m: 'me', s, p, id }).
import { indiaToday } from '../../netlify/lib/marketplace/age.js'
import { jobFromView } from '../../netlify/lib/marketplace/jobShape.js'
import { likeEscape } from '../../netlify/lib/marketplace/jobFilters.js'
import { matchReason } from '../../netlify/lib/marketplace/matchRules.js'
import { empty, join, sqltag as sql } from '@prisma/client/runtime/client'
import { MarketplaceError, notFound } from './errors.js'
import { MAX_PAGE } from './shared.js'

/** The list cursor as sent to the browser (base64url JSON), and back. Anything malformed means "start". */
export function encodeCursor(row, mode = 'all') {
  const c = { m: mode, e: Boolean(row.expired), p: new Date(row.sort_at).toISOString(), id: row.id }
  if (mode === 'me') c.s = Number(row.score)
  return Buffer.from(JSON.stringify(c)).toString('base64url')
}

export function decodeCursor(cursor) {
  if (typeof cursor !== 'string' || !cursor || cursor.length > 300) return null
  try {
    const c = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (typeof c?.e !== 'boolean' || typeof c.p !== 'string' || Number.isNaN(Date.parse(c.p))) return null
    if (typeof c.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(c.id)) return null
    c.m = c.m ?? 'all'
    if (c.m === 'me' && !Number.isInteger(c.s)) return null
    return c
  } catch {
    return null
  }
}

const pageSize = (limit) => Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), MAX_PAGE)

/**
 * The WHERE parts for the filters (spec 0008, AC-3 to AC-6), over public_jobs columns only.
 * `companyMatch(pattern)` may add a match on the real company name; only signedInJobs.js passes one,
 * and only for verified accounts (AC-4).
 */
function filterParts(f, companyMatch) {
  const parts = []
  if (!f) return parts
  if (f.type) parts.push(sql`pj."engagement_type_slug" = ${f.type}`)
  if (f.city) parts.push(sql`pj."city_slug" = ${f.city}`)
  if (f.mode) parts.push(sql`pj."work_mode"::text IN (${f.mode}, 'any')`)
  if (f.skills?.length) parts.push(sql`pj."skill_slugs" && ${f.skills}::text[]`)
  if (f.payUnit) parts.push(sql`pj."pay_unit"::text = ${f.payUnit} AND coalesce(pj."pay_max_paise", pj."pay_min_paise") >= ${f.payMinPaise}`)
  for (const token of f.tokens ?? []) {
    const pattern = `%${likeEscape(token)}%`
    const company = companyMatch ? companyMatch(pattern) : sql`FALSE`
    parts.push(sql`(
      pj."title" ILIKE ${pattern} ESCAPE '\\' OR pj."description" ILIKE ${pattern} ESCAPE '\\'
      OR coalesce(pj."city_label", '') ILIKE ${pattern} ESCAPE '\\'
      OR array_to_string(pj."skills", ' ') ILIKE ${pattern} ESCAPE '\\'
      OR pj."company" ILIKE ${pattern} ESCAPE '\\'
      OR word_similarity(${token}, pj."title") >= 0.4
      OR ${company})`)
  }
  return parts
}

/** The WHERE parts and the score for "jobs for me" (spec 0008, AC-14). */
function matchParts(m) {
  const place =
    m.workMode === 'remote'
      ? sql`pj."work_mode"::text IN ('remote', 'any')`
      : m.workMode === 'any'
        ? sql`TRUE`
        : sql`(pj."work_mode"::text IN ('remote', 'any') OR pj."city_tag_id" = ${m.cityTagId ?? null}::uuid)`
  return [
    sql`NOT (pj."inactive" OR (pj."apply_by" IS NOT NULL AND pj."apply_by" < ${m.today}::date))`,
    sql`pj."engagement_type_tag_id" = ANY(${m.typeIds}::uuid[])`,
    place,
    sql`NOT (pj."id" = ANY(${m.excludeIds}::uuid[]))`,
  ]
}

/**
 * One page of the board. → { items, nextCursor }. With `match` the list is "jobs for me", ranked by
 * shared skills, and each item carries `matchReason`. A cursor from the other mode answers 400.
 */
export async function listPublicJobs(prisma, { cursor, limit, today = indiaToday(), filters = null, match = null, companyMatch = null } = {}) {
  const take = pageSize(limit)
  const mode = match ? 'me' : 'all'
  const c = decodeCursor(cursor)
  if (c && c.m !== mode) throw new MarketplaceError(400, { error: 'invalid', field: 'cursor' })
  const where = [...filterParts(filters, companyMatch), ...(match ? matchParts({ ...match, today }) : [])]
  const score = match
    ? sql`cardinality(ARRAY(SELECT unnest(pj."skill_tag_ids") INTERSECT SELECT unnest(${match.skillIds}::uuid[])))`
    : sql`0`
  const inner = sql`
    SELECT pj."id", pj."ref", pj."company", pj."title", pj."engagement_type_slug", pj."engagement_type_label",
           pj."city_label", pj."work_mode", pj."pay_min_paise", pj."pay_max_paise", pj."pay_unit"::text AS "pay_unit",
           pj."start_date", pj."apply_by", pj."published_at",
           (pj."inactive" OR (pj."apply_by" IS NOT NULL AND pj."apply_by" < ${today}::date)) AS "expired",
           coalesce(pj."published_at", pj."created_at") AS "sort_at",
           ${score}::int AS "score"
    FROM "public_jobs" pj
    ${where.length ? sql`WHERE ${join(where, ' AND ')}` : empty}`
  let after = empty
  if (c && mode === 'all') {
    after = sql`WHERE (j."expired" > ${c.e}::boolean)
       OR (j."expired" = ${c.e}::boolean AND j."sort_at" < ${c.p}::timestamptz)
       OR (j."expired" = ${c.e}::boolean AND j."sort_at" = ${c.p}::timestamptz AND j."id" < ${c.id}::uuid)`
  } else if (c) {
    after = sql`WHERE (j."score" < ${c.s}::int)
       OR (j."score" = ${c.s}::int AND j."sort_at" < ${c.p}::timestamptz)
       OR (j."score" = ${c.s}::int AND j."sort_at" = ${c.p}::timestamptz AND j."id" < ${c.id}::uuid)`
  }
  const order = match ? sql`ORDER BY j."score" DESC, j."sort_at" DESC, j."id" DESC` : sql`ORDER BY j."expired" ASC, j."sort_at" DESC, j."id" DESC`
  const rows = await prisma.$queryRaw(sql`SELECT * FROM (${inner}) j ${after} ${order} LIMIT ${take}`)
  return {
    items: rows.map((r) => {
      const job = jobFromView(r)
      if (!match) return job
      return {
        ...job,
        matchReason: matchReason({ typeLabel: r.engagement_type_label, jobWorkMode: r.work_mode, cityLabel: r.city_label, sharedSkills: Number(r.score) }),
      }
    }),
    nextCursor: rows.length === take ? encodeCursor(rows[rows.length - 1], mode) : null,
  }
}

/** One job by ref for a guest, or 404 (hidden, not public, unknown). */
export async function getPublicJob(prisma, ref, { today = indiaToday() } = {}) {
  const n = Number(ref)
  if (!Number.isInteger(n) || n < 1001 || n > 2_147_483_647) throw notFound()
  const rows = await prisma.$queryRaw`
    SELECT pj."ref", pj."company", pj."title", pj."description", pj."responsibilities", pj."qualifications",
           pj."work_hours", pj."perks", pj."engagement_type_slug", pj."engagement_type_label", pj."city_label",
           pj."work_mode", pj."pay_min_paise", pj."pay_max_paise", pj."pay_unit"::text AS "pay_unit", pj."openings",
           pj."start_date", pj."duration_value", pj."duration_unit"::text AS "duration_unit", pj."experience_min_years",
           pj."apply_by", pj."published_at", pj."skills",
           (pj."inactive" OR (pj."apply_by" IS NOT NULL AND pj."apply_by" < ${today}::date)) AS "expired"
    FROM "public_jobs" pj
    WHERE pj."ref" = ${n}`
  if (!rows.length) throw notFound()
  return jobFromView(rows[0], { detail: true })
}
