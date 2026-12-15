-- CreateTable
CREATE TABLE "EbookReaderState" (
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
CREATE TABLE "EbookBadgeAward" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "bookSlug" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EbookBadgeAward_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EbookReaderState_userId_bookSlug_idx" ON "EbookReaderState"("userId", "bookSlug");

-- CreateIndex
CREATE UNIQUE INDEX "EbookReaderState_learnerId_bookSlug_key" ON "EbookReaderState"("learnerId", "bookSlug");

-- CreateIndex
CREATE INDEX "EbookBadgeAward_userId_bookSlug_idx" ON "EbookBadgeAward"("userId", "bookSlug");

-- CreateIndex
CREATE UNIQUE INDEX "EbookBadgeAward_learnerId_bookSlug_badgeId_key" ON "EbookBadgeAward"("learnerId", "bookSlug", "badgeId");

-- AddForeignKey
ALTER TABLE "EbookReaderState" ADD CONSTRAINT "EbookReaderState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EbookReaderState" ADD CONSTRAINT "EbookReaderState_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EbookBadgeAward" ADD CONSTRAINT "EbookBadgeAward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EbookBadgeAward" ADD CONSTRAINT "EbookBadgeAward_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
