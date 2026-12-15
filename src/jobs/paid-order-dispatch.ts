import { workerErrorCode } from "../db/worker-schema.js";
import { prisma } from "../db/client.js";
import { logger } from "../config/logger.js";
import { ShopService } from "../modules/shop/shop.service.js";
import { SessionNotificationService } from "../modules/programs/session-notification.service.js";

export function initPaidOrderDispatch() {
  let running = false;
  async function dispatch() {
    if (running) return;
    running = true;
    try {
      const [job] = await prisma.$queryRaw<Array<{
        orderId: string; programEnrollmentIds: string[]; emailSentAt: Date | null; attempts: number;
      }>>`
        UPDATE "PaidOrderDispatch"
        SET attempts=attempts+1, "nextAttemptAt"=now()+interval '10 minutes'
        WHERE "orderId"=(SELECT "orderId" FROM "PaidOrderDispatch"
          WHERE "completedAt" IS NULL AND "nextAttemptAt"<=now()
          ORDER BY "nextAttemptAt" LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *
      `;
      if (!job) return;
      try {
        const order = await prisma.order.findUnique({
          where:{id:job.orderId},include:{items:{include:{product:true}}},
        });
        if (order?.paymentStatus === "COMPLETED" && order.orderStatus !== "CANCELLED") {
          if (order.guestEmail && !job.emailSentAt) {
            await ShopService.sendPaidOrderReceipt(order);
            await prisma.$executeRaw`UPDATE "PaidOrderDispatch" SET "emailSentAt"=now() WHERE "orderId"=${job.orderId}`;
          }
          for (const enrollmentId of job.programEnrollmentIds) {
            await SessionNotificationService.notifyProgramEnrollment(enrollmentId);
          }
        }
        await prisma.$executeRaw`
          UPDATE "PaidOrderDispatch" SET "completedAt"=now()
          WHERE "orderId"=${job.orderId} AND attempts=${job.attempts}
        `;
      } catch {
        const delay = Math.min(2 ** Math.min(job.attempts, 10), 720);
        await prisma.$executeRaw`
          UPDATE "PaidOrderDispatch" SET "nextAttemptAt"=now()+${delay}*interval '1 minute'
          WHERE "orderId"=${job.orderId} AND attempts=${job.attempts}
        `;
        logger.warn("Paid order notification queued for retry");
      }
    } catch (error) {
      logger.error("Paid order dispatch unavailable (" + workerErrorCode(error) + ")");
    } finally {
      running = false;
    }
  }
  setInterval(() => void dispatch(),5000).unref();
  void dispatch();
}
