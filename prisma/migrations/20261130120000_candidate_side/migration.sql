-- Spec 0008 (candidate side). Additive only.
-- 1. profile_tags: a candidate's wanted engagement types and skills (spec 0006 design, created now).
-- 2. public_jobs: the same view with tag ids and slugs added at the end, for filters and matching.
--    CREATE OR REPLACE keeps the grants; the masking expressions are unchanged.

-- CreateTable
CREATE TABLE "profile_tags" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_tags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "profile_tags_tag_id_idx" ON "profile_tags"("tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_tags_profile_id_tag_id_key" ON "profile_tags"("profile_id", "tag_id");

-- AddForeignKey (profile child rows go with their profile, spec 0006)
ALTER TABLE "profile_tags" ADD CONSTRAINT "profile_tags_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "candidate_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_tags" ADD CONSTRAINT "profile_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE VIEW "public_jobs" WITH (security_barrier) AS
SELECT
  o."id",
  o."ref",
  o."created_at",
  o."published_at",
  CASE WHEN o."masked" THEN o."masked_company_name" ELSE o."company_name" END AS "company",
  CASE WHEN o."masked" THEN "mask_company_text"(o."title", o."company_name") ELSE o."title" END AS "title",
  CASE WHEN o."masked" THEN "mask_company_text"(o."description", o."company_name") ELSE o."description" END AS "description",
  CASE WHEN o."masked" THEN "mask_company_text"(o."responsibilities", o."company_name") ELSE o."responsibilities" END AS "responsibilities",
  CASE WHEN o."masked" THEN "mask_company_text"(o."qualifications", o."company_name") ELSE o."qualifications" END AS "qualifications",
  CASE WHEN o."masked" THEN "mask_company_text"(o."work_hours", o."company_name") ELSE o."work_hours" END AS "work_hours",
  CASE WHEN o."masked" THEN "mask_company_text"(o."perks", o."company_name") ELSE o."perks" END AS "perks",
  et."slug" AS "engagement_type_slug",
  et."label" AS "engagement_type_label",
  c."label" AS "city_label",
  o."work_mode",
  CASE WHEN o."pay_disclosed" THEN o."pay_min_paise" END AS "pay_min_paise",
  CASE WHEN o."pay_disclosed" THEN o."pay_max_paise" END AS "pay_max_paise",
  CASE WHEN o."pay_disclosed" THEN o."pay_unit" END AS "pay_unit",
  o."openings",
  o."start_date",
  o."duration_value",
  o."duration_unit",
  o."experience_min_years",
  o."apply_by",
  (NOT o."active" OR o."status" IN ('paused', 'filled', 'closed')) AS "inactive",
  coalesce((
    SELECT array_agg(t."label" ORDER BY t."label")
    FROM "opportunity_tags" ot JOIN "tags" t ON t."id" = ot."tag_id"
    WHERE ot."opportunity_id" = o."id" AND t."kind" = 'skill'
  ), ARRAY[]::text[]) AS "skills",
  -- Added by spec 0008: ids and slugs for filters and matching (no names, nothing masked needs them).
  o."engagement_type_tag_id",
  o."city_tag_id",
  c."slug" AS "city_slug",
  coalesce((
    SELECT array_agg(t."id" ORDER BY t."id")
    FROM "opportunity_tags" ot JOIN "tags" t ON t."id" = ot."tag_id"
    WHERE ot."opportunity_id" = o."id" AND t."kind" = 'skill'
  ), ARRAY[]::uuid[]) AS "skill_tag_ids",
  coalesce((
    SELECT array_agg(t."slug" ORDER BY t."slug")
    FROM "opportunity_tags" ot JOIN "tags" t ON t."id" = ot."tag_id"
    WHERE ot."opportunity_id" = o."id" AND t."kind" = 'skill'
  ), ARRAY[]::text[]) AS "skill_slugs"
FROM "opportunities" o
JOIN "tags" et ON et."id" = o."engagement_type_tag_id"
LEFT JOIN "tags" c ON c."id" = o."city_tag_id"
WHERE o."visible" AND o."status" IN ('open', 'paused', 'filled', 'closed');
