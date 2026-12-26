-- Spec 0011: postal_codes reference table, official town source_code on tags, and pin_code on
-- candidate_profiles and opportunities. Additive only; public_jobs view is NOT given pin_code.
CREATE TABLE "postal_codes" (
  "pin_code" char(6) NOT NULL,
  "state" text NOT NULL,
  "district" text NOT NULL DEFAULT '',
  "office_names" text[] NOT NULL DEFAULT ARRAY[]::text[],
  CONSTRAINT "postal_codes_pkey" PRIMARY KEY ("pin_code", "state", "district"),
  CONSTRAINT "postal_codes_pin_format" CHECK ("pin_code" ~ '^[1-9][0-9]{5}$')
);
CREATE INDEX "postal_codes_state_idx" ON "postal_codes"("state");

ALTER TABLE "tags" ADD COLUMN "source_code" text;
CREATE UNIQUE INDEX "tags_source_code_key" ON "tags"("source_code");

ALTER TABLE "candidate_profiles" ADD COLUMN "pin_code" char(6);
ALTER TABLE "candidate_profiles" ADD CONSTRAINT "candidate_profiles_pin_format" CHECK ("pin_code" IS NULL OR "pin_code" ~ '^[1-9][0-9]{5}$');

ALTER TABLE "opportunities" ADD COLUMN "pin_code" char(6);
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_pin_format" CHECK ("pin_code" IS NULL OR "pin_code" ~ '^[1-9][0-9]{5}$');
