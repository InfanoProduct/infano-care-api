-- Run only on an authorized PostgreSQL snapshot or replica with a read-only account.
-- Counts overlap. No profile identifiers, payment references, text or answers are returned.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '45s';
SET LOCAL lock_timeout = '2s';
SELECT
  count(*) FILTER (WHERE "periodStatus" IS NOT NULL) AS legacy_period_profiles,
  count(*) FILTER (WHERE cardinality("worries") > 0) AS legacy_worry_profiles
FROM "LearnerProfile";
SELECT
  count(*) FILTER (WHERE state ? 'st_storm') AS legacy_cloud_states,
  count(*) FILTER (WHERE state ?| ARRAY['moods','cycleLog']) AS health_states,
  count(*) FILTER (WHERE state ?| ARRAY['st_circle','hand']) AS contact_states,
  count(*) FILTER (WHERE state ?| ARRAY['st_letter','st_mir','st_crown','istate']) AS reflection_states
FROM "EbookReaderState";
SELECT
  count(*) FILTER (WHERE type IN ('diary.checkin','journal.entry_saved')) AS private_reward_events,
  count(*) FILTER (WHERE payload ?| ARRAY['mood','text','worries','journalText','answers']) AS sensitive_payloads
FROM "LearningEvent";
SELECT
  (SELECT count(*) FROM "ChildBadge" WHERE "sharedWithParent") AS badges_needing_provenance_review,
  (SELECT count(*) FROM "LearnerJournalEntry") AS course_reflections,
  (SELECT count(*) FROM "JournalEntry") AS journal_entries,
  (SELECT count(*) FROM "CycleLog") AS cycle_logs,
  (SELECT count(*) FROM "LearnerCheckinAttempt") AS quiz_attempts,
  (SELECT count(*) FROM "User" WHERE "marketingOptIn") AS marketing_grants_to_reconcile;
ROLLBACK;
