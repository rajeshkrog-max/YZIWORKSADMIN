-- Spec 0007 (Jira YW-4), slice A task 1, part 2: job flags, the HR role, import runs, database level
-- masking for guests. Hand written (spec 0005 rule 8: generated column, triggers, view, functions,
-- partial and expression indexes). Additive only. Valid on Postgres 18 (production) and 19 (PGlite).
-- Needs the enum values from 20261130000000_hr_jobs_enums and the role yzi_app.

-- =====================================================================================================
-- admin_grants: the role a grant gives (AC-1, call 5). Existing grants stay admin.
-- =====================================================================================================
ALTER TABLE "admin_grants" ADD COLUMN "role" "grant_role" NOT NULL DEFAULT 'admin';

-- =====================================================================================================
-- job_import_runs: one row per completed import (AC-8). Append only for the app.
-- =====================================================================================================
CREATE TABLE "job_import_runs" (
    "id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_kind" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "imported_count" INTEGER NOT NULL,
    "failed_count" INTEGER NOT NULL,
    "errors" JSONB NOT NULL,
    "warnings" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_import_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_import_runs_created_by_id_created_at_idx" ON "job_import_runs"("created_by_id", "created_at");
ALTER TABLE "job_import_runs" ADD CONSTRAINT "job_import_runs_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "job_import_runs" ADD CONSTRAINT "job_import_runs_file_kind" CHECK ("file_kind" IN ('csv', 'xlsx'));
ALTER TABLE "job_import_runs" ADD CONSTRAINT "job_import_runs_counts"
  CHECK ("row_count" >= 0 AND "imported_count" >= 0 AND "failed_count" >= 0 AND "imported_count" + "failed_count" <= "row_count");
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "job_import_runs" FROM yzi_app;

-- =====================================================================================================
-- opportunities: the three flags, the two name columns, the import link (AC-3, YW-1)
-- =====================================================================================================
ALTER TABLE "opportunities"
  ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "visible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "masked" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "company_name" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "masked_company_name" TEXT NOT NULL DEFAULT '********',
  ADD COLUMN "import_run_id" UUID;

-- The mask never reveals the name's length (AC-3).
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_masked_company_name_fixed"
  CHECK ("masked_company_name" = '********');

-- A job points at the import that made it. Deferred, so the run row can be written last in the same
-- transaction, after its counts are known (call 8).
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_import_run_id_fkey"
  FOREIGN KEY ("import_run_id") REFERENCES "job_import_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE
  DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX "opportunities_import_run_id_idx" ON "opportunities"("import_run_id");
CREATE INDEX "opportunities_visible_published_at_idx" ON "opportunities"("visible", "published_at" DESC);

-- company_name always equals the employer's name (call 15). Set on every insert and update of a job,
-- and pushed to every job when an employer is renamed. Code never writes it.
CREATE FUNCTION "opportunities_set_company_name"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  SELECT "name" INTO NEW."company_name" FROM "employers" WHERE "id" = NEW."employer_id";
  RETURN NEW;
END
$fn$;
CREATE TRIGGER "opportunities_company_name" BEFORE INSERT OR UPDATE ON "opportunities"
  FOR EACH ROW EXECUTE FUNCTION "opportunities_set_company_name"();

CREATE FUNCTION "employers_sync_company_name"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."name" IS DISTINCT FROM OLD."name" THEN
    UPDATE "opportunities" SET "company_name" = NEW."name" WHERE "employer_id" = NEW."id";
  END IF;
  RETURN NULL;
END
$fn$;
CREATE TRIGGER "employers_company_name" AFTER UPDATE OF "name" ON "employers"
  FOR EACH ROW EXECUTE FUNCTION "employers_sync_company_name"();

-- Jobs that existed before this migration get their name now (the trigger fills it).
UPDATE "opportunities" SET "employer_id" = "employer_id";

-- The duplicate key (call 14): normalised company, title and city, made by the database itself so it
-- follows every edit and rename. Unique among jobs that are not closed or rejected (AC-7).
ALTER TABLE "opportunities" ADD COLUMN "dedupe_key" TEXT GENERATED ALWAYS AS (
  lower(regexp_replace(btrim("company_name"), '[[:space:]]+', ' ', 'g')) || '|' ||
  lower(regexp_replace(btrim("title"), '[[:space:]]+', ' ', 'g')) || '|' ||
  coalesce("city_tag_id"::text, 'remote')
) STORED;
CREATE UNIQUE INDEX "opportunities_dedupe_key_live" ON "opportunities"("dedupe_key")
  WHERE "status" NOT IN ('closed', 'rejected');

-- =====================================================================================================
-- employers: one employer per normalised name (call 16). Fails loudly if existing rows clash.
-- =====================================================================================================
CREATE UNIQUE INDEX "employers_name_normalised_key"
  ON "employers"(lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g')));

-- =====================================================================================================
-- Masking for guests (AC-16, calls 1 and 21)
-- =====================================================================================================

-- A pattern that matches `name` as whole words, any run of spaces between its words, regex characters
-- taken literally.
CREATE FUNCTION "mask_company_pattern"(name text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $fn$
  SELECT '(?<![[:alnum:]])'
    || regexp_replace(regexp_replace(name, '([\\.^$*+?(){}|\[\]-])', '\\\1', 'g'), ' ', '[[:space:]]+', 'g')
    || '(?![[:alnum:]])'
$fn$;

-- `body` with every occurrence of the company name, and of the name without its legal suffix when what
-- remains has at least 4 characters, replaced by ******** (ignoring case).
CREATE FUNCTION "mask_company_text"(body text, company text) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $fn$
DECLARE
  full_name text := btrim(regexp_replace(coalesce(company, ''), '[[:space:]]+', ' ', 'g'));
  short_name text;
  result text := body;
BEGIN
  IF body IS NULL OR full_name = '' THEN
    RETURN body;
  END IF;
  result := regexp_replace(result, "mask_company_pattern"(full_name), '********', 'gi');
  short_name := btrim(regexp_replace(
    full_name,
    '([[:space:],.]+(pvt|private|ltd|limited|llp|inc)[.]?)+[[:space:],.]*$',
    '',
    'i'
  ));
  IF short_name <> full_name AND char_length(short_name) >= 4 THEN
    result := regexp_replace(result, "mask_company_pattern"(short_name), '********', 'gi');
  END IF;
  RETURN result;
END
$fn$;

-- What guests may read (call 1): visible jobs in a public status, the company and the text already
-- masked when the job is masked. company_name never leaves this view for a masked job.
CREATE VIEW "public_jobs" WITH (security_barrier) AS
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
  ), ARRAY[]::text[]) AS "skills"
FROM "opportunities" o
JOIN "tags" et ON et."id" = o."engagement_type_tag_id"
LEFT JOIN "tags" c ON c."id" = o."city_tag_id"
WHERE o."visible" AND o."status" IN ('open', 'paused', 'filled', 'closed');

REVOKE ALL ON TABLE "public_jobs" FROM yzi_app;
GRANT SELECT ON TABLE "public_jobs" TO yzi_app;
GRANT EXECUTE ON FUNCTION "mask_company_pattern"(text) TO yzi_app;
GRANT EXECUTE ON FUNCTION "mask_company_text"(text, text) TO yzi_app;
