ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "author" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "totalPages" INTEGER;
ALTER TABLE "Product" ALTER COLUMN "author" DROP NOT NULL;
ALTER TABLE "Product" ALTER COLUMN "totalPages" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "communityWaitlist" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "improveCourseOptIn" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "learningStyle" TEXT DEFAULT 'side_by_side',
ADD COLUMN IF NOT EXISTS "notifyOrderUpdates" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "parentConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "parentPin" TEXT,
ADD COLUMN IF NOT EXISTS "pinAskMode" TEXT NOT NULL DEFAULT 'always',
ADD COLUMN IF NOT EXISTS "whatsappLessonNudge" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "whatsappNudgeTime" TEXT DEFAULT '6:30 PM',
ADD COLUMN IF NOT EXISTS "whatsappWeeklySummary" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS "LearnerProfile" (
    "id" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "age" TEXT NOT NULL DEFAULT '11',
    "periodStatus" TEXT,
    "worries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "avatar" TEXT,
    "avatarLook" JSONB,
    "flowersCount" INTEGER NOT NULL DEFAULT 0,
    "petalsCount" INTEGER NOT NULL DEFAULT 0,
    "streakDays" INTEGER NOT NULL DEFAULT 0,
    "completedLessons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Course" (
    "id" TEXT NOT NULL,
    "slug" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "thumbnailUrl" TEXT,
    "audience" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL DEFAULT 999,
    "mrp" DOUBLE PRECISION NOT NULL DEFAULT 1998,
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "videoLanguage" TEXT NOT NULL DEFAULT 'Hinglish',
    "captionLanguage" TEXT NOT NULL DEFAULT 'en',
    "activityLanguage" TEXT NOT NULL DEFAULT 'en',
    "chapterCount" INTEGER NOT NULL DEFAULT 4,
    "lessonCount" INTEGER NOT NULL DEFAULT 15,
    "unlockRule" TEXT NOT NULL DEFAULT 'sequential',
    "parentPreview" TEXT NOT NULL DEFAULT 'all_lessons',
    "lessonSteps" JSONB NOT NULL DEFAULT '[]',
    "playUnlockRule" JSONB NOT NULL DEFAULT '{}',
    "certificateConfig" JSONB NOT NULL DEFAULT '{}',
    "version" TEXT NOT NULL DEFAULT '2026-11-11',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseEnrollment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "pricePaid" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseChapter" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "worldName" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "colors" JSONB NOT NULL DEFAULT '{}',
    "iconSvgPath" TEXT NOT NULL,
    "expert" JSONB NOT NULL DEFAULT '{}',
    "unlockRequires" TEXT,
    "calmMode" BOOLEAN NOT NULL DEFAULT false,
    "contentStatus" TEXT NOT NULL DEFAULT 'medical_review_pending',
    "images" JSONB NOT NULL DEFAULT '{}',
    "checkinId" TEXT,
    "badgeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseChapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseLesson" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "orderInChapter" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "contentStatus" TEXT NOT NULL DEFAULT 'medical_review_pending',
    "calmMode" BOOLEAN NOT NULL DEFAULT false,
    "unlockRequires" TEXT,
    "freePreview" BOOLEAN NOT NULL DEFAULT false,
    "video" JSONB NOT NULL DEFAULT '{}',
    "topics" JSONB NOT NULL DEFAULT '[]',
    "pauseAndThink" JSONB NOT NULL DEFAULT '[]',
    "discoverCards" JSONB NOT NULL DEFAULT '[]',
    "reflect" JSONB NOT NULL DEFAULT '{}',
    "completion" JSONB NOT NULL DEFAULT '{}',
    "imageIds" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseLesson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseActivity" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "estMinutes" INTEGER NOT NULL DEFAULT 3,
    "petalsOnComplete" INTEGER NOT NULL DEFAULT 10,
    "engine" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseCheckin" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "chapterId" TEXT,
    "title" TEXT NOT NULL,
    "questionCount" INTEGER NOT NULL DEFAULT 10,
    "passMark" INTEGER NOT NULL DEFAULT 7,
    "timer" BOOLEAN NOT NULL DEFAULT false,
    "lives" BOOLEAN NOT NULL DEFAULT false,
    "hintsReducePetals" BOOLEAN NOT NULL DEFAULT false,
    "badgeOnPass" TEXT,
    "perfectScoreBadge" TEXT,
    "failTitle" TEXT NOT NULL DEFAULT 'Almost there!',
    "reviewLinks" JSONB NOT NULL DEFAULT '[]',
    "questions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseCheckin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseBadge" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "hiddenUntilEarned" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT NOT NULL,
    "rule" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "petalsOnAward" INTEGER NOT NULL DEFAULT 0,
    "imageId" TEXT,
    "shownToParent" BOOLEAN NOT NULL DEFAULT true,
    "unlocksShopItem" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseBadge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseShopItem" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pricePetals" INTEGER NOT NULL DEFAULT 0,
    "requiresBadgeId" TEXT,
    "freeOnSignup" BOOLEAN NOT NULL DEFAULT false,
    "placeableInGarden" BOOLEAN NOT NULL DEFAULT true,
    "imageId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseShopItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CourseCopyPool" (
    "id" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseCopyPool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LearnerLessonProgress" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "watchPositionS" INTEGER NOT NULL DEFAULT 0,
    "watchPercent" INTEGER NOT NULL DEFAULT 0,
    "stepsDone" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pauseThinkAnswers" JSONB NOT NULL DEFAULT '{}',
    "reflectAnswers" JSONB NOT NULL DEFAULT '{}',
    "bustedMyths" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerLessonProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LearnerActivityResult" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerActivityResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LearnerCheckinAttempt" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "checkinId" TEXT NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "score" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearnerCheckinAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LearnerBadgeAward" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "sharedWithParent" BOOLEAN NOT NULL DEFAULT false,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearnerBadgeAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LearnerPetalLedger" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "refId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearnerPetalLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LearnerJournalEntry" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "lessonId" TEXT,
    "chapterTitle" TEXT NOT NULL DEFAULT 'MY REFLECTIONS',
    "chapterColor" TEXT NOT NULL DEFAULT '#5A4385',
    "prompt" TEXT,
    "text" TEXT NOT NULL,
    "stickerIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerJournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OrderRefundRequest" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "feedback" TEXT,
    "dataOption" TEXT NOT NULL DEFAULT 'keep',
    "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderRefundRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OrderIssueReport" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderIssueReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ParentConcern" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "learnerId" TEXT,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ParentConcern_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LearnerProfile_parentId_idx" ON "LearnerProfile"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Course_slug_key" ON "Course"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourseEnrollment_userId_idx" ON "CourseEnrollment"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourseEnrollment_courseId_idx" ON "CourseEnrollment"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CourseEnrollment_userId_courseId_key" ON "CourseEnrollment"("userId", "courseId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourseChapter_courseId_idx" ON "CourseChapter"("courseId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CourseLesson_chapterId_idx" ON "CourseLesson"("chapterId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CourseActivity_lessonId_key" ON "CourseActivity"("lessonId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CourseCheckin_chapterId_key" ON "CourseCheckin"("chapterId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerLessonProgress_learnerId_idx" ON "LearnerLessonProgress"("learnerId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LearnerLessonProgress_learnerId_lessonId_key" ON "LearnerLessonProgress"("learnerId", "lessonId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerActivityResult_learnerId_idx" ON "LearnerActivityResult"("learnerId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LearnerActivityResult_learnerId_activityId_key" ON "LearnerActivityResult"("learnerId", "activityId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerCheckinAttempt_learnerId_checkinId_idx" ON "LearnerCheckinAttempt"("learnerId", "checkinId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerBadgeAward_learnerId_idx" ON "LearnerBadgeAward"("learnerId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LearnerBadgeAward_learnerId_badgeId_key" ON "LearnerBadgeAward"("learnerId", "badgeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerPetalLedger_learnerId_idx" ON "LearnerPetalLedger"("learnerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerPetalLedger_learnerId_ruleId_refId_idx" ON "LearnerPetalLedger"("learnerId", "ruleId", "refId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LearnerJournalEntry_learnerId_idx" ON "LearnerJournalEntry"("learnerId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "OrderRefundRequest_referenceCode_key" ON "OrderRefundRequest"("referenceCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderRefundRequest_userId_idx" ON "OrderRefundRequest"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderRefundRequest_orderId_idx" ON "OrderRefundRequest"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "OrderIssueReport_referenceCode_key" ON "OrderIssueReport"("referenceCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderIssueReport_userId_idx" ON "OrderIssueReport"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderIssueReport_orderId_idx" ON "OrderIssueReport"("orderId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ParentConcern_userId_idx" ON "ParentConcern"("userId");


-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseEnrollment" ADD CONSTRAINT "CourseEnrollment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseEnrollment" ADD CONSTRAINT "CourseEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseChapter" ADD CONSTRAINT "CourseChapter_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseLesson" ADD CONSTRAINT "CourseLesson_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "CourseChapter"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseActivity" ADD CONSTRAINT "CourseActivity_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "CourseLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseCheckin" ADD CONSTRAINT "CourseCheckin_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "CourseCheckin" ADD CONSTRAINT "CourseCheckin_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "CourseChapter"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LearnerLessonProgress" ADD CONSTRAINT "LearnerLessonProgress_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LearnerLessonProgress" ADD CONSTRAINT "LearnerLessonProgress_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "CourseLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LearnerActivityResult" ADD CONSTRAINT "LearnerActivityResult_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LearnerActivityResult" ADD CONSTRAINT "LearnerActivityResult_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "CourseActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LearnerCheckinAttempt" ADD CONSTRAINT "LearnerCheckinAttempt_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "LearnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- AddForeignKey
DO $$ BEGIN ALTER TABLE "LearnerProfile" ADD CONSTRAINT "LearnerProfile_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
