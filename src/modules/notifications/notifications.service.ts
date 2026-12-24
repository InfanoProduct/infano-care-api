import crypto from "crypto";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../db/client.js";
import { redis } from "../../db/redis.js";
import { compileEmailTemplate } from "../../common/services/template.service.js";
import { EmailProvider, type SendEmailPayload } from "./providers/email.provider.js";
import { WhatsAppProvider, type SendWhatsAppEventPayload } from "./providers/whatsapp.provider.js";
import type {
  ChannelDispatchResult,
  DispatchSummary,
  NotificationCategory,
  NotificationChannel,
  NotificationEvent,
  NotificationEventType,
} from "./notifications.types.js";

const IDEMPOTENCY_TTL_SECONDS = 60 * 60 * 24; // 24 hours

function getDefaultChannels(type: NotificationEventType): NotificationChannel[] {
  switch (type) {
    case "ORDER_PLACED":
    case "ORDER_SHIPPED":
    case "ORDER_DELIVERED":
      return ["EMAIL", "WHATSAPP"];
    case "ORDER_OUT_FOR_DELIVERY":
    case "CART_REMINDER":
      return ["WHATSAPP"];
    case "WEEKLY_PARENT_SUMMARY":
    case "LESSON_NUDGE":
      // No approved WhatsApp templates yet; skip until marketing adds them
      return [];
    default:
      return ["EMAIL"];
  }
}

async function buildEmailPayload(event: NotificationEvent): Promise<SendEmailPayload | null> {
  const to = event.recipient.email?.trim();
  if (!to) return null;

  switch (event.type) {
    case "ORDER_PLACED": {
      const d = event.data;
      const subject = `Order #${d.orderId} - Order Confirmed! 🌸`;
      const preheaderText = d.hasPhysicalItems === false
        ? "Order confirmed. Your digital access is ready!"
        : "Order confirmed. Here's what happens next.";
      const isCOD =
        d.paymentMethod === "COD" ||
        d.paymentMethod === "Cash on Delivery" ||
        d.paymentMethod.toLowerCase().includes("cash on delivery");
      const html = await compileEmailTemplate("order-placed", {
        parent_name: d.parentName,
        order_id: d.orderId,
        order_date: d.orderDate,
        shipping_address: d.shippingAddress,
        payment_method: d.paymentMethod,
        order_items: d.orderItems,
        subtotal: d.subtotal,
        discount: d.discount,
        has_discount: d.hasDiscount,
        total: d.total,
        delivery_charge: d.deliveryCharge,
        has_delivery_charge: d.hasDeliveryCharge,
        is_free_delivery: d.isFreeDelivery,
        track_order_url: d.trackOrderUrl,
        view_order_url: d.viewOrderUrl,
        has_physical_items: d.hasPhysicalItems ?? true,
        has_digital_items: d.hasDigitalItems ?? false,
        isCOD,
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "ORDER_SHIPPED": {
      const d = event.data;
      const subject = `Order #${d.orderId} - Your Infano Care order has been shipped! 📦`;
      const preheaderText = "Track your package in real-time.";
      const html = await compileEmailTemplate("order-shipped", {
        parent_name: d.parentName,
        order_id: d.orderId,
        courier_name: d.courierName,
        tracking_id: d.trackingId,
        has_awb: d.hasAwb ?? Boolean(d.trackingUrl),
        delivery_date: d.deliveryDate,
        shipping_address: d.shippingAddress,
        order_items: d.orderItems,
        track_order_url: d.trackOrderUrl,
        tracking_url: d.trackingUrl || "",
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "ORDER_DELIVERED": {
      const d = event.data;
      const subject = `Order #${d.orderId} - Delivered 📦`;
      const preheaderText = "Your order has been successfully delivered.";
      const html = await compileEmailTemplate("order-delivered", {
        parent_name: d.parentName,
        order_id: d.orderId,
        delivery_date: d.deliveryDate,
        order_items: d.orderItems,
        view_order_url: d.viewOrderUrl,
        explore_url: d.exploreUrl,
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "DEMO_BOOKED": {
      const d = event.data;
      const subject = `Your Demo Session at Infano Care is Confirmed! 🌟`;
      const preheaderText = "Confirmation details for your upcoming interactive demo.";
      const html = await compileEmailTemplate("demo-session-booked", {
        parent_name: d.parentName,
        phone: d.phone,
        email: d.email,
        slot_date: d.slotDate,
        slot_time: d.slotTime,
        comment: d.comment,
        amount: d.amount,
        payment_id: d.paymentId,
        programs: d.programs,
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "PROGRAM_ENROLLED": {
      const d = event.data;
      const subject = `Welcome to ${d.programTitle}! 🎉 Your Enrollment is Confirmed`;
      const preheaderText = `You are successfully enrolled in ${d.programTitle}. Access your dashboard and curriculum now.`;
      const html = await compileEmailTemplate("program-enrolled", {
        recipient_name: d.recipientName,
        program_title: d.programTitle,
        program_tagline: d.programTagline,
        duration: d.duration,
        batch_name: d.batchName,
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "SESSION_SCHEDULED":
    case "SESSION_RESCHEDULED": {
      const d = event.data;
      const isRescheduled = event.type === "SESSION_RESCHEDULED";
      const sessionLabel = d.sessionTitle ? ` (${d.sessionTitle})` : "";
      const subject = isRescheduled
        ? `Session Rescheduled: ${d.programTitle}${sessionLabel} ⏰`
        : `Live Class Scheduled: ${d.programTitle}${sessionLabel} 🎓`;
      const preheaderText = isRescheduled
        ? `Updated date, time, and meeting link for your ${d.programTitle} session.`
        : `Date, time, and join details for your upcoming ${d.programTitle} session.`;
      const html = await compileEmailTemplate("session-scheduled", {
        recipient_name: d.recipientName,
        program_title: d.programTitle,
        session_title: d.sessionTitle,
        batch_name: d.batchName,
        formatted_date: d.formattedDate,
        formatted_time: d.formattedTime,
        expert_name: d.expertName,
        meet_link: d.meetLink,
        is_rescheduled: isRescheduled,
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "AUTH_OTP": {
      const { otp } = event.data;
      const subject = `${otp} is your Infano.Care login code`;
      const preheaderText = "Your single-use Infano.Care verification code.";
      const html = await compileEmailTemplate("auth-otp", {
        otp,
        subject,
        preheaderText,
      });
      return {
        to,
        subject,
        html,
        text: `Your Infano verification code is: ${otp}. It expires in 10 minutes.`,
      };
    }

    case "CONSENT_REQUEST": {
      const { displayName, approvalUrl, privacyUrl } = event.data;
      const subject = `[Infano.Care] ${displayName} wants to join — quick approval needed`;
      const preheaderText = `Parent/guardian approval needed for ${displayName}'s Infano.Care account.`;
      const html = await compileEmailTemplate("consent-request", {
        display_name: displayName,
        approval_url: approvalUrl,
        privacy_url: privacyUrl,
        subject,
        preheaderText,
      });
      return { to, subject, html };
    }

    case "SUPPORT_TICKET_CREATED":
    case "SUPPORT_TICKET_REPLY":
    case "SUPPORT_TICKET_RESOLVED": {
      const { ticketCode, subject: ticketSubject, customerName, extraBody } = event.data;
      const subjectMap = {
        SUPPORT_TICKET_CREATED: `[Infano Support] Ticket ${ticketCode} received`,
        SUPPORT_TICKET_REPLY: `[Infano Support] New reply on ${ticketCode}`,
        SUPPORT_TICKET_RESOLVED: `[Infano Support] Ticket ${ticketCode} resolved`,
      };
      const introMap = {
        SUPPORT_TICKET_CREATED: `We've received your request (${ticketCode}): ${ticketSubject}. Our team will respond shortly.`,
        SUPPORT_TICKET_REPLY: `Our support team replied to your ticket ${ticketCode}:`,
        SUPPORT_TICKET_RESOLVED: `Your support ticket ${ticketCode} (${ticketSubject}) has been marked resolved.`,
      };
      const subject = subjectMap[event.type];
      const html = await compileEmailTemplate("support-ticket", {
        customer_name: customerName || "there",
        intro_text: introMap[event.type],
        extra_body: extraBody,
        ticket_code: ticketCode,
        subject,
        preheaderText: introMap[event.type],
      });
      return { to, subject, html, text: introMap[event.type] };
    }

    case "CRISIS_ALERT": {
      const { teenName, sourceLabel } = event.data;
      const subject = "Urgent Safety Alert — Infano.Care";
      const html = await compileEmailTemplate("crisis-alert", {
        teen_name: teenName,
        source_label: sourceLabel,
        subject,
        preheaderText: `Urgent safety alert for ${teenName}.`,
      });
      return {
        to,
        subject,
        html,
        text: `${teenName} expressed thoughts of distress or self-harm in her ${sourceLabel}. Please check in on her with immediate care and support.`,
      };
    }

    default:
      return null;
  }
}

function buildKonnectlyEventPayload(event: NotificationEvent): SendWhatsAppEventPayload | null {
  const phone = event.recipient.phone?.trim();
  if (!phone) return null;

  const isTransactionalOrder =
    event.type === "ORDER_PLACED" ||
    event.type === "ORDER_SHIPPED" ||
    event.type === "ORDER_OUT_FOR_DELIVERY" ||
    event.type === "ORDER_DELIVERED";

  const base = {
    phone,
    country: event.recipient.country,
    name: event.recipient.name,
    email: event.recipient.email,
    eventId: event.idempotencyKey ? `${event.idempotencyKey}:WHATSAPP` : undefined,
    ...(isTransactionalOrder
      ? {
          optIn: {
            source: "checkout_order_updates",
            wording: "Receive transactional order confirmation and shipping updates on WhatsApp.",
          },
        }
      : {}),
  };

  switch (event.type) {
    case "ORDER_PLACED": {
      const isCod =
        event.data.paymentMethod === "COD" ||
        event.data.paymentMethod.toLowerCase().includes("cash on delivery");
      return {
        ...base,
        event: isCod ? "order.cod_confirmation" : "order.placed",
        data: {
          order_id: event.data.orderId,
          parent_name: event.data.parentName || "Customer",
          product_title: event.data.productTitle,
          shipping_address: event.data.shippingAddress?.full_address || "",
          total: event.data.total,
          payment_method: event.data.paymentMethod,
          is_cod: isCod,
          track_order_url: event.data.trackOrderUrl,
        },
      };
    }

    case "ORDER_SHIPPED":
      return {
        ...base,
        event: "order.shipped",
        data: {
          order_id: event.data.orderId,
          parent_name: event.data.parentName || "Customer",
          courier_name: event.data.courierName,
          tracking_id: event.data.trackingId,
          tracking_url: event.data.trackingUrl || event.data.trackOrderUrl || "https://infano.care/dashboard/parent/orders",
          delivery_date: event.data.deliveryDate,
        },
      };

    case "ORDER_OUT_FOR_DELIVERY":
      return {
        ...base,
        event: "order.out_for_delivery",
        data: {
          order_id: event.data.orderId,
          parent_name: event.data.parentName || "Customer",
        },
      };

    case "ORDER_DELIVERED":
      return {
        ...base,
        event: "order.delivered",
        data: {
          order_id: event.data.orderId,
          parent_name: event.data.parentName || "Customer",
          delivery_date: event.data.deliveryDate,
          view_order_url: event.data.viewOrderUrl || "https://infano.care/dashboard/parent/orders",
        },
      };

    case "CART_REMINDER":
      return {
        ...base,
        event: "cart.reminder",
        data: {
          customer_name: event.data.customerName || "there",
          order_id: event.data.orderId,
          total: event.data.total || "",
        },
      };

    default:
      return null;
  }
}

function getDefaultCategory(type: NotificationEventType): NotificationCategory {
  if (type === "CRISIS_ALERT") return "SAFETY";
  if (type === "WEEKLY_PARENT_SUMMARY" || type === "LESSON_NUDGE" || type === "CART_REMINDER") {
    return "MARKETING";
  }
  return "TRANSACTIONAL";
}

function getEmailTemplateName(type: NotificationEventType): string {
  switch (type) {
    case "ORDER_PLACED":
      return "order-placed";
    case "ORDER_SHIPPED":
      return "order-shipped";
    case "ORDER_DELIVERED":
      return "order-delivered";
    case "DEMO_BOOKED":
      return "demo-session-booked";
    case "SESSION_SCHEDULED":
    case "SESSION_RESCHEDULED":
      return "session-scheduled";
    case "AUTH_OTP":
      return "auth-otp";
    case "CONSENT_REQUEST":
      return "consent-request";
    case "SUPPORT_TICKET_CREATED":
    case "SUPPORT_TICKET_REPLY":
    case "SUPPORT_TICKET_RESOLVED":
      return "support-ticket";
    case "CRISIS_ALERT":
      return "crisis-alert";
    default:
      return type.toLowerCase();
  }
}

function sanitizeEventMetadata(event: NotificationEvent): Record<string, any> {
  switch (event.type) {
    case "AUTH_OTP":
      return { redacted: true };
    case "CRISIS_ALERT":
      return { sourceLabel: event.data.sourceLabel };
    case "ORDER_PLACED":
    case "ORDER_SHIPPED":
    case "ORDER_DELIVERED":
      return { orderId: event.data.orderId };
    case "DEMO_BOOKED":
      return { slotDate: event.data.slotDate, slotTime: event.data.slotTime };
    case "PROGRAM_ENROLLED":
      return { programTitle: event.data.programTitle, batchName: event.data.batchName };
    case "SESSION_SCHEDULED":
    case "SESSION_RESCHEDULED":
      return {
        programTitle: event.data.programTitle,
        sessionTitle: event.data.sessionTitle,
        formattedDate: event.data.formattedDate,
      };
    case "SUPPORT_TICKET_CREATED":
    case "SUPPORT_TICKET_REPLY":
    case "SUPPORT_TICKET_RESOLVED":
      return { ticketCode: event.data.ticketCode };
    default:
      return {};
  }
}

function createUnsubscribeToken(userId: string): string {
  const payload = Buffer.from(JSON.stringify({ uid: userId, iat: Date.now() })).toString("base64url");
  const sig = crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(token: string): { uid: string } | null {
  try {
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expected = crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update(payload).digest("base64url");
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as { uid?: string };
    return decoded?.uid ? { uid: decoded.uid } : null;
  } catch {
    return null;
  }
}

export class NotificationDispatcher {
  private static async checkOptOut(
    event: NotificationEvent,
    channel: NotificationChannel
  ): Promise<string | null> {
    const category = event.category ?? getDefaultCategory(event.type);
    if (category === "SAFETY" || event.type === "AUTH_OTP" || event.type === "CONSENT_REQUEST") {
      return null;
    }

    const userId = event.recipient.userId;
    if (!userId) return null;

    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          notifyOrderUpdates: true,
          marketingOptIn: true,
          whatsappWeeklySummary: true,
          whatsappLessonNudge: true,
        },
      });
      if (!user) return null;

      if (
        (event.type === "ORDER_PLACED" ||
          event.type === "ORDER_SHIPPED" ||
          event.type === "ORDER_DELIVERED") &&
        !user.notifyOrderUpdates
      ) {
        return "User opted out of order updates";
      }

      if (event.type === "WEEKLY_PARENT_SUMMARY" && channel === "WHATSAPP" && !user.whatsappWeeklySummary) {
        return "User opted out of WhatsApp weekly summary";
      }

      if (event.type === "LESSON_NUDGE" && channel === "WHATSAPP" && !user.whatsappLessonNudge) {
        return "User opted out of WhatsApp lesson nudges";
      }

      if (category === "MARKETING" && !user.marketingOptIn) {
        return "User opted out of marketing communications";
      }

      return null;
    } catch (err) {
      logger.warn({ err, userId, eventType: event.type }, "[NOTIF] Preference check failed; proceeding.");
      return null;
    }
  }

  private static async logSkippedOptOut(
    event: NotificationEvent,
    channel: NotificationChannel,
    reason: string,
    templateName?: string
  ): Promise<void> {
    try {
      const channelKey = event.idempotencyKey ? `${event.idempotencyKey}:${channel}` : undefined;
      await prisma.notificationDeliveryLog.create({
        data: {
          userId: event.recipient.userId ?? null,
          eventType: event.type,
          category: event.category ?? getDefaultCategory(event.type),
          channel,
          recipientEmail: event.recipient.email?.trim() || null,
          recipientPhone: event.recipient.phone?.trim() || null,
          templateName: templateName ?? null,
          idempotencyKey: channelKey ?? null,
          payload: sanitizeEventMetadata(event),
          status: "SKIPPED_OPT_OUT",
          lastError: reason,
          attempts: 0,
        },
      });
    } catch (err) {
      logger.warn({ err, eventType: event.type, channel }, "[NOTIF] Failed to log SKIPPED_OPT_OUT");
    }
  }
  private static async isDuplicate(idempotencyKey: string, channel: NotificationChannel): Promise<boolean> {
    const channelKey = `${idempotencyKey}:${channel}`;
    try {
      const existingRedis = await redis.get(`notif:dedup:${channelKey}`);
      if (existingRedis) return true;
    } catch (err) {
      logger.warn({ err, idempotencyKey, channel }, "[NOTIF] Redis idempotency check failed; checking DB.");
    }

    try {
      const existingDb = await prisma.notificationDeliveryLog.findUnique({
        where: { idempotencyKey: channelKey },
        select: { status: true },
      });
      if (existingDb && (existingDb.status === "SENT" || existingDb.status === "DELIVERED" || existingDb.status === "QUEUED")) {
        await this.markSent(idempotencyKey, channel);
        return true;
      }
    } catch (err) {
      logger.warn({ err, idempotencyKey, channel }, "[NOTIF] DB idempotency check failed; proceeding.");
    }

    return false;
  }

  private static async markSent(idempotencyKey: string, channel: NotificationChannel): Promise<void> {
    try {
      const key = `notif:dedup:${idempotencyKey}:${channel}`;
      await redis.setex(key, IDEMPOTENCY_TTL_SECONDS, "1");
    } catch (err) {
      logger.warn({ err, idempotencyKey, channel }, "[NOTIF] Redis idempotency mark failed.");
    }
  }

  private static async createDeliveryLog(
    event: NotificationEvent,
    channel: NotificationChannel,
    templateName?: string
  ): Promise<string | null> {
    try {
      const channelKey = event.idempotencyKey ? `${event.idempotencyKey}:${channel}` : undefined;
      const log = await prisma.notificationDeliveryLog.create({
        data: {
          userId: event.recipient.userId ?? null,
          eventType: event.type,
          category: event.category ?? getDefaultCategory(event.type),
          channel,
          recipientEmail: event.recipient.email?.trim() || null,
          recipientPhone: event.recipient.phone?.trim() || null,
          templateName: templateName ?? null,
          idempotencyKey: channelKey ?? null,
          payload: sanitizeEventMetadata(event),
          status: "QUEUED",
        },
        select: { id: true },
      });
      return log.id;
    } catch (err) {
      logger.warn({ err, eventType: event.type, channel }, "[NOTIF] Failed to create NotificationDeliveryLog");
      return null;
    }
  }

  private static async executeWithRetry(
    fn: () => Promise<{ success: boolean; skipped?: boolean; providerMessageId?: string; error?: string; retryable?: boolean }>,
    maxAttempts = 3
  ): Promise<{
    result: { success: boolean; skipped?: boolean; providerMessageId?: string; error?: string; retryable?: boolean };
    attempts: number;
  }> {
    let attempts = 0;
    let lastResult: { success: boolean; skipped?: boolean; providerMessageId?: string; error?: string; retryable?: boolean } = {
      success: false,
      error: "Not executed",
    };

    while (attempts < maxAttempts) {
      attempts++;
      lastResult = await fn();
      if (lastResult.success || lastResult.skipped || !lastResult.retryable || attempts >= maxAttempts) {
        break;
      }
      const backoffMs = 500 * Math.pow(3, attempts - 1); // 500ms, 1500ms
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }

    return { result: lastResult, attempts };
  }

  private static async finalizeDeliveryLog(
    logId: string | null,
    result: { success: boolean; skipped?: boolean; providerMessageId?: string; error?: string },
    attempts = 1
  ): Promise<void> {
    if (!logId) return;
    try {
      await prisma.notificationDeliveryLog.update({
        where: { id: logId },
        data: {
          status: result.success ? "SENT" : "FAILED",
          providerMessageId: result.providerMessageId ?? null,
          attempts: result.skipped ? 0 : attempts,
          lastError: result.success ? null : result.error ?? "Unknown error",
          sentAt: result.success ? new Date() : null,
        },
      });
    } catch (err) {
      logger.warn({ err, logId }, "[NOTIF] Failed to update NotificationDeliveryLog");
    }
  }

  static async dispatch(event: NotificationEvent): Promise<DispatchSummary> {
    const channels = event.channels ?? getDefaultChannels(event.type);
    const results: ChannelDispatchResult[] = [];

    for (const channel of channels) {
      if (event.idempotencyKey && (await this.isDuplicate(event.idempotencyKey, channel))) {
        logger.info(
          { eventType: event.type, idempotencyKey: event.idempotencyKey, channel },
          "[NOTIF] Duplicate notification skipped via idempotency key"
        );
        results.push({
          channel,
          result: { success: true, skipped: true },
        });
        continue;
      }

      if (channel === "EMAIL") {
        if (!event.recipient.email?.trim()) {
          results.push({
            channel,
            result: { success: false, skipped: true, error: "No email address on recipient" },
          });
          continue;
        }
        const optOutReason = await this.checkOptOut(event, "EMAIL");
        if (optOutReason) {
          await this.logSkippedOptOut(event, "EMAIL", optOutReason, getEmailTemplateName(event.type));
          results.push({
            channel,
            result: { success: false, skipped: true, error: optOutReason },
          });
          continue;
        }
        let logId: string | null = null;
        try {
          const emailPayload = await buildEmailPayload(event);
          if (!emailPayload) {
            results.push({
              channel,
              result: { success: false, skipped: true, error: `No email builder for ${event.type}` },
            });
            continue;
          }
          const category = event.category ?? getDefaultCategory(event.type);
          if (category === "MARKETING" && event.recipient.userId) {
            const token = createUnsubscribeToken(event.recipient.userId);
            const appUrl = (env.APP_URL || "https://api.infano.care").replace(/\/$/, "");
            const unsubUrl = `${appUrl}/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`;
            emailPayload.headers = {
              ...emailPayload.headers,
              "List-Unsubscribe": `<${unsubUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            };
          }
          logId = await this.createDeliveryLog(event, "EMAIL", getEmailTemplateName(event.type));
          const maxAttempts = event.type === "AUTH_OTP" ? 1 : 3;
          const { result: res, attempts } = await this.executeWithRetry(
            () => EmailProvider.send(emailPayload),
            maxAttempts
          );
          await this.finalizeDeliveryLog(logId, res, attempts);
          if (res.success && event.idempotencyKey) {
            await this.markSent(event.idempotencyKey, channel);
          }
          results.push({ channel, result: res });
        } catch (err: any) {
          logger.error({ err, eventType: event.type }, "[NOTIF] Email dispatch error");
          const errRes = { success: false, error: err?.message || String(err), retryable: true };
          await this.finalizeDeliveryLog(logId, errRes);
          results.push({ channel, result: errRes });
        }
      } else if (channel === "WHATSAPP") {
        if (!event.recipient.phone?.trim()) {
          results.push({
            channel,
            result: { success: false, skipped: true, error: "No phone number on recipient" },
          });
          continue;
        }
        const waEvent = buildKonnectlyEventPayload(event);
        if (!waEvent) {
          results.push({
            channel,
            result: { success: false, skipped: true, error: `No WhatsApp event mapping for ${event.type}` },
          });
          continue;
        }
        const optOutReason = await this.checkOptOut(event, "WHATSAPP");
        if (optOutReason) {
          await this.logSkippedOptOut(event, "WHATSAPP", optOutReason, waEvent.event);
          results.push({
            channel,
            result: { success: false, skipped: true, error: optOutReason },
          });
          continue;
        }
        const logId = await this.createDeliveryLog(event, "WHATSAPP", waEvent.event);
        const { result: res, attempts } = await this.executeWithRetry(() =>
          WhatsAppProvider.sendEvent(waEvent)
        );
        await this.finalizeDeliveryLog(logId, res, attempts);
        if (res.success && event.idempotencyKey) {
          await this.markSent(event.idempotencyKey, channel);
        }
        results.push({ channel, result: res });
      }
    }

    return {
      eventType: event.type,
      idempotencyKey: event.idempotencyKey,
      results,
    };
  }

  static async dispatchMany(events: NotificationEvent[]): Promise<DispatchSummary[]> {
    const settled = await Promise.allSettled(events.map((e) => this.dispatch(e)));
    return settled.map((item, idx) => {
      if (item.status === "fulfilled") {
        return item.value;
      }
      return {
        eventType: events[idx]!.type,
        idempotencyKey: events[idx]?.idempotencyKey,
        results: [
          {
            channel: "EMAIL",
            result: { success: false, error: item.reason?.message || String(item.reason) },
          },
        ],
      };
    });
  }
}
