ALTER TABLE "Order" ADD COLUMN "checkoutQuote" JSONB;
CREATE TABLE "PaidOrderDispatch" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "programEnrollmentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "emailSentAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3)
);
CREATE INDEX "PaidOrderDispatch_nextAttemptAt_idx" ON "PaidOrderDispatch"("nextAttemptAt");
