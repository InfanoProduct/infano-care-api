-- AlterTable: Persist Invoice ID on Order
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "invoiceId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Order_invoiceId_key" ON "Order"("invoiceId");

-- CreateTable: SupportTicket
CREATE TABLE IF NOT EXISTS "SupportTicket" (
    "id" TEXT NOT NULL,
    "ticketCode" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'CONTACT_FORM',
    "productCategory" TEXT NOT NULL DEFAULT 'GENERAL',
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "userId" TEXT,
    "customerName" TEXT,
    "customerEmail" TEXT,
    "customerPhone" TEXT,
    "orderId" TEXT,
    "orderCode" TEXT,
    "invoiceId" TEXT,
    "productId" TEXT,
    "productCode" TEXT,
    "productTitle" TEXT,
    "enquiryId" TEXT,
    "refundRequestId" TEXT,
    "issueReportId" TEXT,
    "parentConcernId" TEXT,
    "assignedToId" TEXT,
    "assignedToName" TEXT,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB,
    "slaDueAt" TIMESTAMP(3),
    "firstResponseAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable: SupportMessage
CREATE TABLE IF NOT EXISTS "SupportMessage" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "senderType" TEXT NOT NULL DEFAULT 'CUSTOMER',
    "senderId" TEXT,
    "senderName" TEXT,
    "body" TEXT NOT NULL,
    "attachments" JSONB,
    "isInternalNote" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SupportTicket_ticketCode_key" ON "SupportTicket"("ticketCode");
CREATE INDEX IF NOT EXISTS "SupportTicket_userId_idx" ON "SupportTicket"("userId");
CREATE INDEX IF NOT EXISTS "SupportTicket_orderId_idx" ON "SupportTicket"("orderId");
CREATE INDEX IF NOT EXISTS "SupportTicket_enquiryId_idx" ON "SupportTicket"("enquiryId");
CREATE INDEX IF NOT EXISTS "SupportTicket_status_priority_idx" ON "SupportTicket"("status", "priority");
CREATE INDEX IF NOT EXISTS "SupportTicket_source_idx" ON "SupportTicket"("source");
CREATE INDEX IF NOT EXISTS "SupportTicket_createdAt_idx" ON "SupportTicket"("createdAt");
CREATE INDEX IF NOT EXISTS "SupportMessage_ticketId_createdAt_idx" ON "SupportMessage"("ticketId", "createdAt");

-- AddForeignKey (idempotent check)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'SupportMessage_ticketId_fkey'
    ) THEN
        ALTER TABLE "SupportMessage"
        ADD CONSTRAINT "SupportMessage_ticketId_fkey"
        FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
