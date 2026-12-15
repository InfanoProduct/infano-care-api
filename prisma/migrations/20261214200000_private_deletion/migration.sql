-- NOT VALID protects new writes without guessing ownership of legacy orphans.
ALTER TABLE "ChildEntitlement" ADD CONSTRAINT "ChildEntitlement_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "LearningEvent" ADD CONSTRAINT "LearningEvent_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildMetric" ADD CONSTRAINT "ChildMetric_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildMetricEntity" ADD CONSTRAINT "ChildMetricEntity_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "RewardAward" ADD CONSTRAINT "RewardAward_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildWallet" ADD CONSTRAINT "ChildWallet_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildBadge" ADD CONSTRAINT "ChildBadge_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildInventory" ADD CONSTRAINT "ChildInventory_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildActiveDay" ADD CONSTRAINT "ChildActiveDay_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ChildWish" ADD CONSTRAINT "ChildWish_childId_fkey"
  FOREIGN KEY ("childId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE CASCADE NOT VALID;
ALTER TABLE "ParentConcern" ADD CONSTRAINT "ParentConcern_learnerId_fkey"
  FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"(id) ON UPDATE CASCADE ON DELETE SET NULL NOT VALID;

CREATE TABLE "DeletionJob" (
  id TEXT PRIMARY KEY,
  "ownerId" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','REVIEW','RETRY','COMPLETE')),
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "evidenceRef" TEXT,
  "concernIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  CHECK (status <> 'COMPLETE' OR ("completedAt" IS NOT NULL AND length(trim("evidenceRef")) > 0 AND "evidenceRef" IS NOT NULL))
);
CREATE INDEX "DeletionJob_ownerId_createdAt_idx" ON "DeletionJob"("ownerId","createdAt");
CREATE INDEX "DeletionJob_status_nextAttemptAt_idx" ON "DeletionJob"(status,"nextAttemptAt");

-- Enqueue even when deletion originates in an account cascade.
CREATE FUNCTION queue_learner_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "DeletionJob"(id,"ownerId","subjectId","concernIds")
  VALUES (gen_random_uuid()::text,OLD."parentId",OLD.id,
    ARRAY(SELECT id FROM "ParentConcern" WHERE "learnerId"=OLD.id))
  ON CONFLICT ("subjectId") DO NOTHING;
  RETURN OLD;
END $$;
CREATE TRIGGER queue_learner_cleanup BEFORE DELETE ON "LearnerProfile"
FOR EACH ROW EXECUTE FUNCTION queue_learner_cleanup();

CREATE FUNCTION prevent_learner_restore() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM "DeletionJob" WHERE "subjectId"=NEW.id) THEN
    RAISE EXCEPTION 'Learner previously removed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prevent_learner_restore BEFORE INSERT OR UPDATE OF id ON "LearnerProfile"
FOR EACH ROW EXECUTE FUNCTION prevent_learner_restore();
