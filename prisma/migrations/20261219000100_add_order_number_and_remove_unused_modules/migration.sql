-- 1. Add persistent orderNumber to Order and backfill existing rows
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "orderNumber" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Order_orderNumber_key" ON "Order"("orderNumber");
UPDATE "Order"
SET "orderNumber" = 'INF-' || UPPER(RIGHT(REPLACE("id", '-', ''), 8))
WHERE "orderNumber" IS NULL;

-- 2. Drop columns from retained tables (PeerLine / Community)
ALTER TABLE "CommunityEvent" DROP CONSTRAINT IF EXISTS "CommunityEvent_circleId_fkey";
ALTER TABLE "CommunityEvent" DROP COLUMN IF EXISTS "circleId";
ALTER TABLE "Enquiry" DROP COLUMN IF EXISTS "peerMentorName";
ALTER TABLE "User" DROP COLUMN IF EXISTS "communityWaitlist";
ALTER TABLE "User" DROP COLUMN IF EXISTS "peerOnboarding";

-- 3. Drop removed module tables (PeerLine, Community/Circles, Quest, Friends)
DROP TABLE IF EXISTS "_CircleMembers" CASCADE;
DROP TABLE IF EXISTS "_CircleModerators" CASCADE;
DROP TABLE IF EXISTS "CommunityActivityLog" CASCADE;
DROP TABLE IF EXISTS "CommunityBookmark" CASCADE;
DROP TABLE IF EXISTS "CommunityReply" CASCADE;
DROP TABLE IF EXISTS "CommunityPost" CASCADE;
DROP TABLE IF EXISTS "CommunityCircle" CASCADE;
DROP TABLE IF EXISTS "PostReaction" CASCADE;
DROP TABLE IF EXISTS "ModerationAppeal" CASCADE;
DROP TABLE IF EXISTS "ModerationLog" CASCADE;

DROP TABLE IF EXISTS "PeerLineMessage" CASCADE;
DROP TABLE IF EXISTS "PeerLineSession" CASCADE;
DROP TABLE IF EXISTS "PeerLineTopic" CASCADE;
DROP TABLE IF EXISTS "PeerLineCertificationEpisode" CASCADE;
DROP TABLE IF EXISTS "PeerLineCertificationCourse" CASCADE;
DROP TABLE IF EXISTS "PeerApplication" CASCADE;

DROP TABLE IF EXISTS "UserDailyQuest" CASCADE;
DROP TABLE IF EXISTS "QuestTemplate" CASCADE;
DROP TABLE IF EXISTS "SeasonalEvent" CASCADE;
DROP TABLE IF EXISTS "UserWeeklyChallenge" CASCADE;
DROP TABLE IF EXISTS "QuestWeeklyChallenge" CASCADE;

DROP TABLE IF EXISTS "FriendMessage" CASCADE;
DROP TABLE IF EXISTS "FriendMatch" CASCADE;
DROP TABLE IF EXISTS "FriendProfile" CASCADE;

-- 4. Drop removed enums
DROP TYPE IF EXISTS "PeerLineStatus";
DROP TYPE IF EXISTS "PostStatus";
DROP TYPE IF EXISTS "CrisisSeverity";
DROP TYPE IF EXISTS "ModerationDecision";
DROP TYPE IF EXISTS "MatchStatus";
