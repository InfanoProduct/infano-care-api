-- Create LearnerCertificate table for HerNext Course Certificate of Confidence
-- Idempotent migration: safe to run multiple times.

CREATE TABLE IF NOT EXISTS "LearnerCertificate" (
    "id" TEXT NOT NULL,
    "certificateCode" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "courseTitle" TEXT NOT NULL,
    "score" INTEGER,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearnerCertificate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LearnerCertificate_certificateCode_key"
    ON "LearnerCertificate"("certificateCode");

CREATE UNIQUE INDEX IF NOT EXISTS "LearnerCertificate_learnerId_courseId_key"
    ON "LearnerCertificate"("learnerId", "courseId");

CREATE INDEX IF NOT EXISTS "LearnerCertificate_learnerId_idx"
    ON "LearnerCertificate"("learnerId");

CREATE INDEX IF NOT EXISTS "LearnerCertificate_certificateCode_idx"
    ON "LearnerCertificate"("certificateCode");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'LearnerCertificate_learnerId_fkey'
    ) THEN
        ALTER TABLE "LearnerCertificate"
            ADD CONSTRAINT "LearnerCertificate_learnerId_fkey"
            FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'LearnerCertificate_courseId_fkey'
    ) THEN
        ALTER TABLE "LearnerCertificate"
            ADD CONSTRAINT "LearnerCertificate_courseId_fkey"
            FOREIGN KEY ("courseId") REFERENCES "Course"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
