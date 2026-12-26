-- Spec 0007 (Jira YW-4), slice A task 1, part 1: the enum values the hr_jobs migration needs.
-- Alone on purpose: a value added with ALTER TYPE ... ADD VALUE cannot be used in the same transaction.
-- Additive only. Valid on Postgres 18 (production) and 19 (PGlite in npm test).

-- AlterEnum: HR actions are logged with their own actor kind (spec 0007 call 8).
ALTER TYPE "actor_kind" ADD VALUE IF NOT EXISTS 'hr';

-- AlterEnum: an import run is a logged entity (spec 0007 call 8).
ALTER TYPE "entity_type" ADD VALUE IF NOT EXISTS 'job_import_run';

-- CreateEnum: what an admin grant gives (spec 0007 call 5).
CREATE TYPE "grant_role" AS ENUM ('admin', 'hr');
