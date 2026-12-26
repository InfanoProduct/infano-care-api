import crypto from "crypto";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../db/client.js";
import { redis } from "../../db/redis.js";
import { normalizePhone, normalizePhoneE164 } from "../../common/utils/phone.js";
import { verifyUnsubscribeToken } from "./notifications.service.js";

const WEBHOOK_MAX_AGE_SECONDS = 300;
const WEBHOOK_DEDUP_TTL_SECONDS = 60 * 60 * 24;

function verifyKonnectlySignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!signatureHeader) return false;

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => {
      const [k, v] = part.trim().split("=");
      return [k, v];
    })
  );

  const timestampStr = parts["t"];
  const v1 = parts["v1"];
  if (!timestampStr || !v1) return false;

  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp)) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) >= WEBHOOK_MAX_AGE_SECONDS) {
    return false;
  }

  const rawString = Buffer.isBuffer(rawBody) ? rawBody.toString("utf-8") : rawBody;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestampStr}.${rawString}`)
    .digest("hex");

  if (v1.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(v1, "utf8"), Buffer.from(expected, "utf8"));
}

async function handlePhoneOptOut(rawPhone: string): Promise<void> {
  const e164 = normalizePhoneE164(rawPhone);
  const inPhone = normalizePhone(rawPhone);
  const digits = rawPhone.replace(/[^\d]/g, "");
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

  const phoneCandidates = Array.from(new Set([rawPhone, e164, inPhone].filter(Boolean)));
  await prisma.user.updateMany({
    where: {
      OR: [
        { phone: { in: phoneCandidates } },
        ...(last10.length === 10 ? [{ phone: { endsWith: last10 } }] : []),
      ],
    },
    data: {
      marketingOptIn: false,
      whatsappWeeklySummary: false,
      whatsappLessonNudge: false,
    },
  });
}

export class NotificationsController {
  static async handleKonnectlyWebhook(req: Request, res: Response) {
    try {
      const rawBody: Buffer | string =
        (req as any).rawBody ?? (typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}));

      const secret = env.KONNECTLY_WEBHOOK_SECRET || process.env.KONNECTLY_WEBHOOK_SECRET;
      if (!secret) {
        if (process.env.NODE_ENV === "production") {
          logger.error("[KONNECTLY_WEBHOOK] KONNECTLY_WEBHOOK_SECRET is not configured in production");
          return res.status(500).json({ error: "Webhook verification not configured" });
        }
      } else {
        const sigHeader = req.header("x-konnectly-signature") || req.header("X-Konnectly-Signature");
        if (!verifyKonnectlySignature(rawBody, sigHeader, secret)) {
          logger.warn("[KONNECTLY_WEBHOOK] Invalid or stale webhook signature");
          return res.status(401).json({ error: "Invalid signature" });
        }
      }

      const payloadText = Buffer.isBuffer(rawBody) ? rawBody.toString("utf-8") : rawBody;
      const event = payloadText ? (JSON.parse(payloadText) as any) : {};
      const eventId = event?.id as string | undefined;
      const eventName =
        (event?.event as string | undefined) ||
        req.header("x-konnectly-event") ||
        req.header("X-Konnectly-Event") ||
        "";

      if (eventId) {
        const dedupKey = `notif:wh:konnectly:${eventId}`;
        try {
          const already = await redis.get(dedupKey);
          if (already) {
            return res.status(200).json({ received: true, duplicate: true });
          }
          await redis.setex(dedupKey, WEBHOOK_DEDUP_TTL_SECONDS, "1");
        } catch (redisErr) {
          logger.warn({ redisErr, eventId }, "[KONNECTLY_WEBHOOK] Redis dedup check failed");
        }
      }

      const data = event?.data || {};

      if (eventName === "message.status" || eventName === "message.sent") {
        const providerIds = [data.wa_message_id, data.id, data.message_id].filter(
          (v): v is string => typeof v === "string" && v.length > 0
        );
        const status = String(data.status || (eventName === "message.sent" ? "sent" : "")).toLowerCase();

        if (providerIds.length > 0 && status) {
          const existing = await prisma.notificationDeliveryLog.findFirst({
            where: { providerMessageId: { in: providerIds } },
            select: { id: true, sentAt: true },
          });

          if (existing) {
            if (status === "delivered" || status === "read") {
              await prisma.notificationDeliveryLog.update({
                where: { id: existing.id },
                data: {
                  status: "DELIVERED",
                  deliveredAt: new Date(),
                  sentAt: existing.sentAt ?? new Date(),
                },
              });
            } else if (status === "sent") {
              await prisma.notificationDeliveryLog.update({
                where: { id: existing.id },
                data: {
                  status: "SENT",
                  sentAt: existing.sentAt ?? new Date(),
                },
              });
            } else if (status === "failed") {
              await prisma.notificationDeliveryLog.update({
                where: { id: existing.id },
                data: {
                  status: "FAILED",
                  lastError: data.error || data.reason || "Delivery failed via Konnectly webhook",
                },
              });
            }
          }
        }
      } else if (eventName === "contact.opted_out") {
        const phone = data.phone || data.contact_phone;
        if (typeof phone === "string" && phone.trim()) {
          await handlePhoneOptOut(phone.trim());
          logger.info({ phone }, "[KONNECTLY_WEBHOOK] Processed contact.opted_out");
        }
      } else if (eventName === "message.received") {
        const phone = data.contact_phone || data.phone;
        const textBody = String(
          data?.content?.text?.body ||
            data?.content?.text ||
            data?.content?.button?.payload ||
            data?.content?.button?.text ||
            ""
        )
          .trim()
          .toUpperCase();

        if (typeof phone === "string" && phone.trim() && (textBody === "STOP" || textBody === "UNSUBSCRIBE")) {
          await handlePhoneOptOut(phone.trim());
          logger.info({ phone, textBody }, "[KONNECTLY_WEBHOOK] Processed inbound STOP/UNSUBSCRIBE");
        }
      }

      return res.status(200).json({ received: true });
    } catch (err) {
      logger.error({ err }, "[KONNECTLY_WEBHOOK] Error handling webhook");
      return res.status(500).json({ error: "Webhook processing error" });
    }
  }

  static async unsubscribe(req: Request, res: Response) {
    const token = (req.query.token as string) || (req.body?.token as string) || "";
    const verified = token ? verifyUnsubscribeToken(token) : null;

    if (!verified) {
      if (req.method === "POST") {
        return res.status(400).json({ error: "Invalid or expired unsubscribe token" });
      }
      return res.status(400).send("<h2>Invalid or expired unsubscribe link.</h2>");
    }

    await prisma.user.update({
      where: { id: verified.uid },
      data: { marketingOptIn: false },
    });

    logger.info({ userId: verified.uid }, "[NOTIF] User unsubscribed from marketing emails");

    if (req.method === "POST") {
      return res.status(200).json({ success: true });
    }

    return res
      .status(200)
      .send(
        "<!DOCTYPE html><html><body style='font-family:sans-serif;text-align:center;padding:48px;'><h2>You have been unsubscribed</h2><p>You will no longer receive optional marketing emails from Infano.Care.</p></body></html>"
      );
  }

  static async listDeliveryLogs(req: Request, res: Response) {
    try {
      const channel = req.query.channel as string | undefined;
      const status = req.query.status as string | undefined;
      const eventType = req.query.eventType as string | undefined;
      const recipientEmail = req.query.recipientEmail as string | undefined;
      const recipientPhone = req.query.recipientPhone as string | undefined;
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const where: any = {};
      if (channel === "EMAIL" || channel === "WHATSAPP") where.channel = channel;
      if (status && ["QUEUED", "SENT", "DELIVERED", "FAILED", "SKIPPED_OPT_OUT"].includes(status)) {
        where.status = status;
      }
      if (eventType) where.eventType = eventType;
      if (recipientEmail) where.recipientEmail = { contains: recipientEmail, mode: "insensitive" };
      if (recipientPhone) where.recipientPhone = { contains: recipientPhone };

      const [logs, total] = await Promise.all([
        prisma.notificationDeliveryLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.notificationDeliveryLog.count({ where }),
      ]);

      return res.json({ logs, total, limit, offset });
    } catch (err) {
      logger.error({ err }, "[NOTIF_ADMIN] Failed to list delivery logs");
      return res.status(500).json({ error: "Failed to fetch notification delivery logs" });
    }
  }
}
