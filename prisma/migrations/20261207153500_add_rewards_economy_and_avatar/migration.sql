-- AlterTable: Add avatarLook JSON to LearnerProfile
ALTER TABLE "LearnerProfile" ADD COLUMN IF NOT EXISTS "avatarLook" JSONB;

-- CreateTable: Offering
CREATE TABLE IF NOT EXISTS "Offering" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "ageBand" TEXT NOT NULL,
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "requiresDelivery" BOOLEAN NOT NULL DEFAULT false,
    "colorBg" TEXT NOT NULL,
    "colorInk" TEXT NOT NULL,
    CONSTRAINT "Offering_pkey" PRIMARY KEY ("key")
);

-- CreateTable: GardenLevel
CREATE TABLE IF NOT EXISTS "GardenLevel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minLifetimePetals" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    CONSTRAINT "GardenLevel_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GardenLevel_minLifetimePetals_key" ON "GardenLevel"("minLifetimePetals");

-- CreateTable: RewardRule
CREATE TABLE IF NOT EXISTS "RewardRule" (
    "id" TEXT NOT NULL,
    "offeringKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "petals" INTEGER NOT NULL,
    "capScope" TEXT NOT NULL,
    "entityKey" TEXT,
    "maxOccurrences" INTEGER,
    "cadenceLabel" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'seed',
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "RewardRule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RewardRule_eventType_active_idx" ON "RewardRule"("eventType", "active");

-- CreateTable: RewardBadge
CREATE TABLE IF NOT EXISTS "RewardBadge" (
    "id" TEXT NOT NULL,
    "offeringKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "howToEarn" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "colorBg" TEXT NOT NULL,
    "colorInk" TEXT NOT NULL,
    "bonusPetals" INTEGER NOT NULL DEFAULT 0,
    "metric" TEXT NOT NULL,
    "goal" INTEGER NOT NULL,
    "secretUntilEarned" BOOLEAN NOT NULL DEFAULT false,
    "showToParentDefault" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'seed',
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "RewardBadge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RewardBadge_metric_active_idx" ON "RewardBadge"("metric", "active");

-- CreateTable: ShopItem
CREATE TABLE IF NOT EXISTS "ShopItem" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pricePetals" INTEGER NOT NULL,
    "requiresBadgeId" TEXT,
    "freeOnSignup" BOOLEAN NOT NULL DEFAULT false,
    "icon" TEXT NOT NULL DEFAULT '✨',
    "sortOrder" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'seed',
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ShopItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable: ChildEntitlement
CREATE TABLE IF NOT EXISTS "ChildEntitlement" (
    "childId" TEXT NOT NULL,
    "offeringKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "sourceOrderId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChildEntitlement_pkey" PRIMARY KEY ("childId", "offeringKey")
);
CREATE INDEX IF NOT EXISTS "ChildEntitlement_childId_idx" ON "ChildEntitlement"("childId");

-- CreateTable: LearningEvent
CREATE TABLE IF NOT EXISTS "LearningEvent" (
    "id" TEXT NOT NULL,
    "childId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "localDate" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" JSONB,
    CONSTRAINT "LearningEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LearningEvent_childId_occurredAt_idx" ON "LearningEvent"("childId", "occurredAt");

-- CreateTable: ChildMetric
CREATE TABLE IF NOT EXISTS "ChildMetric" (
    "childId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ChildMetric_pkey" PRIMARY KEY ("childId", "metric")
);

-- CreateTable: ChildMetricEntity
CREATE TABLE IF NOT EXISTS "ChildMetricEntity" (
    "childId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    CONSTRAINT "ChildMetricEntity_pkey" PRIMARY KEY ("childId", "metric", "entity")
);

-- CreateTable: RewardAward
CREATE TABLE IF NOT EXISTS "RewardAward" (
    "childId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "capKey" TEXT NOT NULL,
    "ledgerId" TEXT,
    CONSTRAINT "RewardAward_pkey" PRIMARY KEY ("childId", "ruleId", "capKey")
);

-- CreateTable: ChildWallet
CREATE TABLE IF NOT EXISTS "ChildWallet" (
    "childId" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "lifetimeEarned" INTEGER NOT NULL DEFAULT 0,
    "spent" INTEGER NOT NULL DEFAULT 0,
    "levelId" TEXT NOT NULL DEFAULT 'sprout',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChildWallet_pkey" PRIMARY KEY ("childId")
);

-- CreateTable: ChildBadge
CREATE TABLE IF NOT EXISTS "ChildBadge" (
    "childId" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sharedWithParent" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "ChildBadge_pkey" PRIMARY KEY ("childId", "badgeId")
);

-- CreateTable: ChildInventory
CREATE TABLE IF NOT EXISTS "ChildInventory" (
    "childId" TEXT NOT NULL,
    "shopItemId" TEXT NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChildInventory_pkey" PRIMARY KEY ("childId", "shopItemId")
);

-- CreateTable: ChildActiveDay
CREATE TABLE IF NOT EXISTS "ChildActiveDay" (
    "childId" TEXT NOT NULL,
    "localDate" TEXT NOT NULL,
    CONSTRAINT "ChildActiveDay_pkey" PRIMARY KEY ("childId", "localDate")
);

-- CreateTable: ChildWish
CREATE TABLE IF NOT EXISTS "ChildWish" (
    "childId" TEXT NOT NULL,
    "offeringKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChildWish_pkey" PRIMARY KEY ("childId", "offeringKey")
);

-- CreateTable: GiftCode
CREATE TABLE IF NOT EXISTS "GiftCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "offeringKeys" TEXT[] NOT NULL,
    "recipientNote" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "redeemedByUserId" TEXT,
    "redeemedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GiftCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GiftCode_code_key" ON "GiftCode"("code");
