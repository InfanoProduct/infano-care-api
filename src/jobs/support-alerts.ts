import { workerErrorCode } from "../db/worker-schema.js";
import { prisma } from "../db/client.js";
import { sendEmail } from "../common/services/email.service.js";
import { logger } from "../config/logger.js";

export async function queueSupportDeadlines() {
  return prisma.$executeRaw`
    INSERT INTO "SupportDeadlineAlert"("ticketId",kind)
    SELECT t.id, alert.kind FROM "SupportTicket" t
    CROSS JOIN LATERAL (VALUES
      ('ACK_SOON',CASE WHEN t."acknowledgedAt" IS NULL THEN t."acknowledgeDueAt"-interval '4 hours' END),
      ('ACK_OVERDUE',CASE WHEN t."acknowledgedAt" IS NULL THEN t."acknowledgeDueAt" END),
      ('RESOLUTION_SOON',t."resolutionDueAt"-interval '24 hours'),
      ('RESOLUTION_OVERDUE',t."resolutionDueAt"),
      ('OUTER_SOON',t."outerDueAt"-interval '7 days'),
      ('OUTER_OVERDUE',t."outerDueAt")
    ) AS alert(kind,due)
    WHERE t.status NOT IN ('RESOLVED','CLOSED') AND alert.due<=now()
    ON CONFLICT ("ticketId",kind) DO NOTHING
  `;
}

export function startSupportAlerts() {
  let running = false;
  async function poll() {
    if (running) return;
    running = true;
    try {
      await queueSupportDeadlines();
      for (const safety of [true,false]) {
        const recipient = safety ? process.env.SUPPORT_SAFEGUARDING_ALERT_EMAIL : process.env.SUPPORT_DEPUTY_ALERT_EMAIL;
        // These are private, staffed mailboxes configured by operations.
        if (!recipient) continue;
        const [alert] = await prisma.$queryRaw<Array<{ticketId:string;kind:string;attempts:number}>>`
          UPDATE "SupportDeadlineAlert" SET attempts=attempts+1, "nextAttemptAt"=now()+interval '10 minutes'
          WHERE ("ticketId",kind)=(SELECT a."ticketId",a.kind FROM "SupportDeadlineAlert" a
            JOIN "SupportTicket" t ON t.id=a."ticketId"
            WHERE a."deliveredAt" IS NULL AND a."nextAttemptAt"<=now()
            AND (t."requestType"='SAFETY')=${safety}
            AND t.status NOT IN ('CLOSED','RESOLVED')
            AND (a.kind NOT LIKE 'ACK_%' OR t."acknowledgedAt" IS NULL)
            ORDER BY (a.kind='SAFETY_NEW') DESC, a."nextAttemptAt" LIMIT 1 FOR UPDATE OF a SKIP LOCKED)
          RETURNING "ticketId",kind,attempts
        `;
        if (!alert) continue;
        try {
          const result = await sendEmail(recipient,"Infano support queue needs attention",
            "<p>Sign in to the support console to review the queue.</p>");
          if (!result?.messageId) throw new Error("Support alert delivery unavailable");
          await prisma.$executeRaw`
            UPDATE "SupportDeadlineAlert" SET "deliveredAt"=now()
            WHERE "ticketId"=${alert.ticketId} AND kind=${alert.kind} AND attempts=${alert.attempts}
          `;
        } catch {
          logger.warn("Support alert awaiting retry");
        }
      }
    } catch (error) {
      logger.error("Support alert queue unavailable (" + workerErrorCode(error) + ")");
    } finally {
      running = false;
    }
  }
  setInterval(() => void poll(),15000).unref();
  void poll();
}
