-- Spec 0016: jobs read from other job boards, and the status of each feed. Additive only.

CREATE TABLE "feed_jobs" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT,
    "description" TEXT NOT NULL,
    "location_text" TEXT,
    "country" TEXT,
    "remote" BOOLEAN NOT NULL DEFAULT false,
    "job_type" TEXT,
    "category" TEXT NOT NULL,
    "source_category" TEXT,
    "tags" TEXT[],
    "salary_text" TEXT,
    "posted_at" TIMESTAMPTZ(6) NOT NULL,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "missed_syncs" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "content_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "feed_jobs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "feed_jobs_source_source_id_key" ON "feed_jobs"("source", "source_id");
CREATE INDEX "feed_jobs_active_posted_at_id_idx" ON "feed_jobs"("active", "posted_at" DESC, "id" DESC);
CREATE INDEX "feed_jobs_source_active_idx" ON "feed_jobs"("source", "active");
CREATE INDEX "feed_jobs_category_active_idx" ON "feed_jobs"("category", "active");

-- Search: a title or company contains the typed words (ILIKE). pg_trgm is created while provisioning (rule 8).
CREATE INDEX "feed_jobs_title_trgm_idx" ON "feed_jobs" USING GIN ("title" gin_trgm_ops);
CREATE INDEX "feed_jobs_company_trgm_idx" ON "feed_jobs" USING GIN ("company" gin_trgm_ops);

-- feed_jobs: only https links, so a feed can never put a script or file link in front of a visitor
ALTER TABLE "feed_jobs" ADD CONSTRAINT "feed_jobs_url_https" CHECK ("url" LIKE 'https://%');

CREATE TABLE "feed_sources" (
    "source" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_attempt_at" TIMESTAMPTZ(6),
    "last_success_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "last_fetched" INTEGER NOT NULL DEFAULT 0,
    "last_new" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "feed_sources_pkey" PRIMARY KEY ("source")
);
