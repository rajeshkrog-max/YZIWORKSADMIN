-- Spec 0019: an application for a YZI Works listed job is a logged entity. Alone on purpose: a value added with
-- ALTER TYPE ... ADD VALUE cannot be used in the same transaction. Additive only.
ALTER TYPE "entity_type" ADD VALUE IF NOT EXISTS 'feed_job_application';
