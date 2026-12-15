-- CreateTable
CREATE TABLE IF NOT EXISTS "EbookReaderState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "bookSlug" TEXT NOT NULL,
    "state" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EbookReaderState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EbookBadgeAward" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "bookSlug" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EbookBadgeAward_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EbookReaderState_userId_bookSlug_idx" ON "EbookReaderState"("userId", "bookSlug");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EbookReaderState_learnerId_bookSlug_key" ON "EbookReaderState"("learnerId", "bookSlug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EbookBadgeAward_userId_bookSlug_idx" ON "EbookBadgeAward"("userId", "bookSlug");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EbookBadgeAward_learnerId_bookSlug_badgeId_key" ON "EbookBadgeAward"("learnerId", "bookSlug", "badgeId");

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "EbookReaderState" ADD CONSTRAINT "EbookReaderState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "EbookReaderState" ADD CONSTRAINT "EbookReaderState_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "EbookBadgeAward" ADD CONSTRAINT "EbookBadgeAward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "EbookBadgeAward" ADD CONSTRAINT "EbookBadgeAward_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
