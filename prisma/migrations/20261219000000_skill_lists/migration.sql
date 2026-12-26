-- Spec 0013 (item 12): the HR Lists screen for skills. A renamed or merged skill keeps its old name as an alias,
-- so typing the old name still finds the skill. A merged skill points at the one it was merged into and is
-- always switched off. Only adds columns, a check and an index.
ALTER TABLE "tags" ADD COLUMN "search_aliases" text[] NOT NULL DEFAULT ARRAY[]::text[];
ALTER TABLE "tags" ADD COLUMN "merged_into_id" uuid;
ALTER TABLE "tags" ADD CONSTRAINT "tags_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "tags"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tags" ADD CONSTRAINT "tags_merge_rules" CHECK ("merged_into_id" IS NULL OR ("active" = false AND "merged_into_id" <> "id"));
CREATE INDEX "tags_merged_into_id_idx" ON "tags"("merged_into_id");
