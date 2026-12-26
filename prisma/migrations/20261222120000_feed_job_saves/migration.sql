-- Spec 0016: a signed in person can save a job from the Around the web feed. Additive only.

CREATE TABLE "feed_job_saves" (
    "user_id" UUID NOT NULL,
    "feed_job_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_job_saves_pkey" PRIMARY KEY ("user_id","feed_job_id")
);

CREATE INDEX "feed_job_saves_user_id_created_at_idx" ON "feed_job_saves"("user_id", "created_at" DESC);

ALTER TABLE "feed_job_saves" ADD CONSTRAINT "feed_job_saves_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_job_saves" ADD CONSTRAINT "feed_job_saves_feed_job_id_fkey" FOREIGN KEY ("feed_job_id") REFERENCES "feed_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
