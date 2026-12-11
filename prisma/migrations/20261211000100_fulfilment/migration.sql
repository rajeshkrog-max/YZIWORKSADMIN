-- Spec 0006 slice 4, built with spec 0012: engagements and internal notes. Additive only.

CREATE TYPE "engagement_status" AS ENUM ('assigned', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE "payment_status" AS ENUM ('not_due', 'due', 'paid', 'waived', 'disputed');

CREATE TABLE "engagements" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "status" "engagement_status" NOT NULL DEFAULT 'assigned',
    "status_reason" TEXT,
    "payment_status" "payment_status" NOT NULL DEFAULT 'not_due',
    "agreed_pay_paise" INTEGER,
    "agreed_pay_unit" "pay_unit",
    "start_date" DATE,
    "end_date" DATE,
    "owner_admin_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "engagements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "engagements_application_id_idx" ON "engagements"("application_id");
CREATE INDEX "engagements_owner_admin_id_idx" ON "engagements"("owner_admin_id");

ALTER TABLE "engagements" ADD CONSTRAINT "engagements_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_owner_admin_id_fkey" FOREIGN KEY ("owner_admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- engagements: the end is not before the start; a pay amount and its unit come together (or not at all)
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_dates" CHECK ("end_date" IS NULL OR "start_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_pay_pair" CHECK (("agreed_pay_paise" IS NULL) = ("agreed_pay_unit" IS NULL));
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_pay_not_negative" CHECK ("agreed_pay_paise" IS NULL OR "agreed_pay_paise" >= 0);
-- engagements: one live placement per application (a cancelled one may be replaced), AC-6
CREATE UNIQUE INDEX "engagements_one_active" ON "engagements"("application_id") WHERE "status" <> 'cancelled';

CREATE TABLE "notes" (
    "id" UUID NOT NULL,
    "entity_type" "entity_type" NOT NULL,
    "entity_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notes_entity_type_entity_id_created_at_idx" ON "notes"("entity_type", "entity_id", "created_at");
CREATE INDEX "notes_author_id_idx" ON "notes"("author_id");
ALTER TABLE "notes" ADD CONSTRAINT "notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notes" ADD CONSTRAINT "notes_body_not_blank" CHECK (length(btrim("body")) > 0);

-- notes are append only for the app (spec 0006 AC-8), like activity_log
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "notes" FROM yzi_app;
