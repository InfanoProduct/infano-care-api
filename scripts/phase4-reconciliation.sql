-- Run with read-only credentials. This is a local exception list.
-- Compare provider settlement exports and COD remittances separately.
BEGIN READ ONLY;
SELECT id, "invoiceId", "createdAt", currency, "totalAmount",
       "paymentMethod", "paymentStatus", "orderStatus",
       "razorpayOrderId", "razorpayPaymentId", "paypalOrderId", "paypalCaptureId"
FROM "Order"
WHERE ("paymentMethod"='ONLINE' AND "paymentStatus" IN ('PENDING','FAILED')
       AND "createdAt" < now()-interval '15 minutes')
   OR ("paymentMethod"='ONLINE' AND "paymentStatus"='COMPLETED'
       AND "razorpayPaymentId" IS NULL AND "paypalCaptureId" IS NULL)
   OR ("paymentMethod"='COD' AND "orderStatus"='DELIVERED' AND "paymentStatus"<>'COMPLETED')
   OR ("orderStatus"='ON_HOLD' AND "paymentStatus"='COMPLETED')
ORDER BY "createdAt";
SELECT "orderId", attempts, "nextAttemptAt"
FROM "PaidOrderDispatch"
WHERE "completedAt" IS NULL AND attempts > 0
ORDER BY "nextAttemptAt";
COMMIT;
