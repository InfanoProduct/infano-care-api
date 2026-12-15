-- AlterTable
ALTER TABLE "User" ALTER COLUMN "whatsappWeeklySummary" SET DEFAULT false,
ALTER COLUMN "whatsappLessonNudge" SET DEFAULT false,
ALTER COLUMN "notifyOrderUpdates" SET DEFAULT false,
ALTER COLUMN "improveCourseOptIn" SET DEFAULT false;

-- CreateTable
CREATE TABLE "FamilyAuthority" (
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "binding" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "grantId" TEXT,
    "version" TEXT,
    "locale" TEXT,
    "learnerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "choices" JSONB,

    CONSTRAINT "FamilyAuthority_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "FamilyConsentEvent" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "learnerId" TEXT,
    "purpose" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'web',
    "reference" TEXT NOT NULL,
    "notice" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyConsentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FamilyAuthority_reference_key" ON "FamilyAuthority"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyAuthority_grantId_key" ON "FamilyAuthority"("grantId");

-- CreateIndex
CREATE INDEX "FamilyConsentEvent_actorId_createdAt_idx" ON "FamilyConsentEvent"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "FamilyConsentEvent_reference_idx" ON "FamilyConsentEvent"("reference");

-- AddForeignKey
ALTER TABLE "FamilyAuthority" ADD CONSTRAINT "FamilyAuthority_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnerProfile" ALTER COLUMN "age" DROP DEFAULT;

CREATE FUNCTION family_contact_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.phone IS DISTINCT FROM OLD.phone OR NEW.email IS DISTINCT FROM OLD.email THEN
    DELETE FROM "FamilyAuthority" WHERE "userId" = OLD.id;
    NEW."parentConsent" := false;
    NEW."notifyOrderUpdates" := false;
    NEW."marketingOptIn" := false;
    NEW."whatsappWeeklySummary" := false;
    NEW."whatsappLessonNudge" := false;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reset_family BEFORE UPDATE OF phone,email ON "User"
FOR EACH ROW EXECUTE FUNCTION family_contact_changed();

CREATE FUNCTION protect_family_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Consent events are append-only';
END $$;
CREATE TRIGGER immutable_events BEFORE UPDATE OR DELETE OR TRUNCATE ON "FamilyConsentEvent"
FOR EACH STATEMENT EXECUTE FUNCTION protect_family_events();
