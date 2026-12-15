-- OFFLINE RESTORE ONLY. Load the restricted deletion ledger into a temp
-- table named restore_deletions("subjectId" text PRIMARY KEY,"ownerId" text NOT NULL).
-- Reconcile the imported count against the external ledger before proceeding.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT FROM restore_deletions r JOIN "LearnerProfile" l
             ON l.id=r."subjectId" WHERE l."parentId"<>r."ownerId") THEN
    RAISE EXCEPTION 'Restore ownership mismatch';
  END IF;
END $$;

INSERT INTO "DeletionJob"(id,"subjectId","ownerId")
  SELECT gen_random_uuid()::text,"subjectId","ownerId" FROM restore_deletions
  ON CONFLICT ("subjectId") DO UPDATE SET status='PENDING',"nextAttemptAt"=now(),
    "completedAt"=NULL,"evidenceRef"=NULL;
DELETE FROM "FamilyAuthority" WHERE "userId" IN (SELECT "ownerId" FROM restore_deletions);
UPDATE "User" SET "parentConsent"=false,"notifyOrderUpdates"=false,"marketingOptIn"=false,
  "whatsappWeeklySummary"=false,"whatsappLessonNudge"=false
  WHERE id IN (SELECT "ownerId" FROM restore_deletions);
UPDATE "DeletionJob" j SET "concernIds"=ARRAY(
  SELECT DISTINCT unnest(j."concernIds" || ARRAY(SELECT id FROM "ParentConcern" WHERE "learnerId"=j."subjectId"))
) WHERE j."subjectId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "LearnerProfile" WHERE id IN (SELECT "subjectId" FROM restore_deletions);
-- Remove pre-constraint orphan copies that cannot be reached by a cascade.
DELETE FROM "ChildEntitlement" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "LearningEvent" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildMetric" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildMetricEntity" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "RewardAward" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildWallet" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildBadge" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildInventory" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildActiveDay" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
DELETE FROM "ChildWish" WHERE "childId" IN (SELECT "subjectId" FROM restore_deletions);
COMMIT;
