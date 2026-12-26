-- Spec 0006 slice 3, built with spec 0012: quick assessments. Additive only.

CREATE TYPE "assessment_kind" AS ENUM ('candidate', 'employer');
CREATE TYPE "assessment_status" AS ENUM ('started', 'scored', 'failed');

CREATE TABLE "assessment_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "assessment_kind" NOT NULL,
    "employer_id" UUID,
    "question_set_version" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "answers" JSONB,
    "score" SMALLINT,
    "tips" TEXT,
    "status" "assessment_status" NOT NULL DEFAULT 'started',
    "ai_model" TEXT,
    "scored_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assessment_attempts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "assessment_attempts_user_id_kind_created_at_idx" ON "assessment_attempts"("user_id", "kind", "created_at");
CREATE INDEX "assessment_attempts_employer_id_idx" ON "assessment_attempts"("employer_id");
CREATE INDEX "assessment_attempts_created_at_idx" ON "assessment_attempts"("created_at");

ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_employer_id_fkey" FOREIGN KEY ("employer_id") REFERENCES "employers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- assessment_attempts: an employer attempt names its employer, a candidate one never does
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_employer_by_kind"
  CHECK (("kind" = 'employer') = ("employer_id" IS NOT NULL));
-- assessment_attempts: a score exactly when scored, from 0 to 100
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_score_when_scored"
  CHECK (("status" = 'scored') = ("score" IS NOT NULL));
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_score_range"
  CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= 100));
-- assessment_attempts: one running attempt per person and kind (AC-19), so a double click starts one
CREATE UNIQUE INDEX "assessment_attempts_one_started" ON "assessment_attempts"("user_id", "kind") WHERE "status" = 'started';
