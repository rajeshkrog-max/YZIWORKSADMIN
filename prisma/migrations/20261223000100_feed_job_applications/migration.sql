-- Spec 0019: an application with a CV for a job read from a partner's board and shown on the YZI Works list. Additive only.

CREATE TABLE "feed_job_applications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "feed_job_id" UUID,
    "job_title" TEXT NOT NULL,
    "resume_file_id" UUID NOT NULL,
    "consented_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_job_applications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "feed_job_applications_user_id_feed_job_id_key" ON "feed_job_applications"("user_id", "feed_job_id");
CREATE INDEX "feed_job_applications_created_at_idx" ON "feed_job_applications"("created_at" DESC);

ALTER TABLE "feed_job_applications" ADD CONSTRAINT "feed_job_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "feed_job_applications" ADD CONSTRAINT "feed_job_applications_feed_job_id_fkey" FOREIGN KEY ("feed_job_id") REFERENCES "feed_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "feed_job_applications" ADD CONSTRAINT "feed_job_applications_resume_file_id_fkey" FOREIGN KEY ("resume_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
