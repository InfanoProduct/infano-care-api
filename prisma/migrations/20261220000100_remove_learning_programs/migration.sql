-- Remove Learning Program module tables and ExpertSessionSchedule foreign keys/columns
-- Idempotent migration: safe to run multiple times without affecting HerNext Course or School Programme.

-- 1. Drop indexes and foreign key constraints on ExpertSessionSchedule referencing Program / ProgramBatch
ALTER TABLE "ExpertSessionSchedule" DROP CONSTRAINT IF EXISTS "ExpertSessionSchedule_batchId_fkey";
ALTER TABLE "ExpertSessionSchedule" DROP CONSTRAINT IF EXISTS "ExpertSessionSchedule_programId_fkey";

DROP INDEX IF EXISTS "ExpertSessionSchedule_batchId_idx";
DROP INDEX IF EXISTS "ExpertSessionSchedule_status_programId_scheduledAt_idx";
DROP INDEX IF EXISTS "ExpertSessionSchedule_programId_createdAt_idx";

ALTER TABLE "ExpertSessionSchedule" DROP COLUMN IF EXISTS "batchId";
ALTER TABLE "ExpertSessionSchedule" DROP COLUMN IF EXISTS "programId";

-- 2. Drop Learning Program tables in dependency order
DROP TABLE IF EXISTS "ProgramEnrollment" CASCADE;
DROP TABLE IF EXISTS "ProgramBatch" CASCADE;
DROP TABLE IF EXISTS "DemoSession" CASCADE;
DROP TABLE IF EXISTS "Program" CASCADE;
