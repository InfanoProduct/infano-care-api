-- CreateTable
CREATE TABLE "Survey" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "noticeVersion" TEXT NOT NULL DEFAULT 'pp-consent-v1',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Survey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyResponse" (
    "id" TEXT NOT NULL,
    "responseCode" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "resumeTokenHash" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'direct',
    "linkCode" TEXT,
    "ageBand" TEXT,
    "lastStep" INTEGER NOT NULL DEFAULT 0,
    "deviceType" TEXT,
    "noticeVersion" TEXT NOT NULL DEFAULT 'pp-consent-v1',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SurveyResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyAnswer" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "screenMs" INTEGER,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyConsent" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "noticeVersion" TEXT NOT NULL DEFAULT 'pp-consent-v1',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "SurveyConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyContact" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "firstNameEnc" TEXT NOT NULL,
    "firstNameIv" TEXT NOT NULL,
    "whatsappEnc" TEXT NOT NULL,
    "whatsappIv" TEXT NOT NULL,
    "callStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "deleteAfter" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyEvent" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "responseId" TEXT,
    "event" TEXT NOT NULL,
    "step" INTEGER,
    "channel" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SurveyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Survey_slug_key" ON "Survey"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyResponse_responseCode_key" ON "SurveyResponse"("responseCode");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyResponse_resumeTokenHash_key" ON "SurveyResponse"("resumeTokenHash");

-- CreateIndex
CREATE INDEX "SurveyResponse_surveyId_startedAt_idx" ON "SurveyResponse"("surveyId", "startedAt");

-- CreateIndex
CREATE INDEX "SurveyResponse_surveyId_ageBand_channel_idx" ON "SurveyResponse"("surveyId", "ageBand", "channel");

-- CreateIndex
CREATE INDEX "SurveyAnswer_questionId_idx" ON "SurveyAnswer"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyAnswer_responseId_questionId_key" ON "SurveyAnswer"("responseId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyConsent_responseId_type_key" ON "SurveyConsent"("responseId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyContact_responseId_key" ON "SurveyContact"("responseId");

-- CreateIndex
CREATE INDEX "SurveyEvent_surveyId_event_at_idx" ON "SurveyEvent"("surveyId", "event", "at");

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyAnswer" ADD CONSTRAINT "SurveyAnswer_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "SurveyResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyConsent" ADD CONSTRAINT "SurveyConsent_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "SurveyResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyContact" ADD CONSTRAINT "SurveyContact_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "SurveyResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyEvent" ADD CONSTRAINT "SurveyEvent_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyEvent" ADD CONSTRAINT "SurveyEvent_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "SurveyResponse"("id") ON DELETE SET NULL ON UPDATE CASCADE;
