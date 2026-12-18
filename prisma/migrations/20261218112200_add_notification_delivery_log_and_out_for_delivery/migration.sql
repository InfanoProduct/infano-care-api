-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'OUT_FOR_DELIVERY';

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('TRANSACTIONAL', 'MARKETING', 'SAFETY');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED_OPT_OUT');

-- CreateTable
CREATE TABLE "NotificationDeliveryLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "eventType" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL DEFAULT 'TRANSACTIONAL',
    "channel" "NotificationChannel" NOT NULL,
    "recipientEmail" TEXT,
    "recipientPhone" TEXT,
    "templateName" TEXT,
    "idempotencyKey" TEXT,
    "payload" JSONB DEFAULT '{}',
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "providerMessageId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDeliveryLog_idempotencyKey_key" ON "NotificationDeliveryLog"("idempotencyKey");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_userId_createdAt_idx" ON "NotificationDeliveryLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_status_createdAt_idx" ON "NotificationDeliveryLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_eventType_channel_idx" ON "NotificationDeliveryLog"("eventType", "channel");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_providerMessageId_idx" ON "NotificationDeliveryLog"("providerMessageId");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_recipientEmail_idx" ON "NotificationDeliveryLog"("recipientEmail");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_recipientPhone_idx" ON "NotificationDeliveryLog"("recipientPhone");

-- AddForeignKey
ALTER TABLE "NotificationDeliveryLog" ADD CONSTRAINT "NotificationDeliveryLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
