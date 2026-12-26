-- Performance indexes for Work page tab toggles and filters (spec 0016, 0019).
-- Additive only: partial indexes match `active = true` in feedWhere(), and the description
-- trigram index allows BitmapOr scans when keyword search matches title, company or description.

CREATE INDEX IF NOT EXISTS "feed_jobs_active_source_posted_at_id_idx"
  ON "feed_jobs"("source", "posted_at" DESC, "id" DESC)
  WHERE "active" = true;

CREATE INDEX IF NOT EXISTS "feed_jobs_active_category_posted_at_id_idx"
  ON "feed_jobs"("category", "posted_at" DESC, "id" DESC)
  WHERE "active" = true;

CREATE INDEX IF NOT EXISTS "feed_jobs_active_job_type_posted_at_id_idx"
  ON "feed_jobs"("job_type", "posted_at" DESC, "id" DESC)
  WHERE "active" = true;

CREATE INDEX IF NOT EXISTS "feed_jobs_active_remote_posted_at_id_idx"
  ON "feed_jobs"("remote", "posted_at" DESC, "id" DESC)
  WHERE "active" = true;

CREATE INDEX IF NOT EXISTS "feed_jobs_active_lower_country_posted_at_id_idx"
  ON "feed_jobs"(lower("country"), "posted_at" DESC, "id" DESC)
  WHERE "active" = true AND "country" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "feed_jobs_description_trgm_idx"
  ON "feed_jobs" USING GIN ("description" gin_trgm_ops)
  WHERE "active" = true;
