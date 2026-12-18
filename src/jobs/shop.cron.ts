import cron from "node-cron";
import { PaymentMethod, PaymentStatus } from "@prisma/client";
import { prisma } from "../db/client.js";
import { redis } from "../db/redis.js";
import { logger } from "../config/logger.js";
import { NotificationDispatcher } from "../modules/notifications/notifications.service.js";
import { formatOrderCode } from "../modules/support/support.service.js";

async function acquireShopCronLock(jobName: string, ttlSeconds: number): Promise<boolean> {
  try {
    const key = `cron:lock:${jobName}`;
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, ttlSeconds);
      return true;
    }
    return false;
  } catch (err) {
    logger.warn({ err, jobName }, "[SHOP_CRON] Redis lock failed; proceeding locally");
    return true;
  }
}

export function initShopJobs() {
  // Run every 30 minutes to send WhatsApp cart_reminder for abandoned online checkouts (2h–24h old)
  cron.schedule("*/30 * * * *", async () => {
    try {
      const locked = await acquireShopCronLock("shop_cart_reminder", 1500);
      if (!locked) return;

      const now = Date.now();
      const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000);
      const twentyFourHoursAgo = new Date(now - 24 * 60 * 60 * 1000);

      const pendingOrders = await prisma.order.findMany({
        where: {
          paymentMethod: PaymentMethod.ONLINE,
          paymentStatus: PaymentStatus.PENDING,
          guestPhone: { not: null },
          createdAt: {
            gte: twentyFourHoursAgo,
            lte: twoHoursAgo,
          },
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          userId: true,
          guestName: true,
          guestPhone: true,
          country: true,
          currency: true,
          totalAmount: true,
        },
      });

      if (pendingOrders.length === 0) return;

      // Avoid reminding customers who already completed another order in the last 24h
      const phones = Array.from(
        new Set(pendingOrders.map((o) => o.guestPhone).filter((p): p is string => Boolean(p)))
      );
      const completedRecent = await prisma.order.findMany({
        where: {
          guestPhone: { in: phones },
          paymentStatus: PaymentStatus.COMPLETED,
          createdAt: { gte: twentyFourHoursAgo },
        },
        select: { guestPhone: true },
      });
      const completedPhoneSet = new Set(completedRecent.map((o) => o.guestPhone).filter(Boolean));

      // Deduplicate per phone within this batch so a user with multiple retries gets 1 reminder
      const seenPhones = new Set<string>();

      for (const order of pendingOrders) {
        const phone = order.guestPhone?.trim();
        if (!phone || completedPhoneSet.has(phone) || seenPhones.has(phone)) continue;
        seenPhones.add(phone);

        const sym = order.currency === "USD" ? "$" : order.currency === "GBP" ? "£" : "₹";

        await NotificationDispatcher.dispatch({
          type: "CART_REMINDER",
          category: "MARKETING",
          idempotencyKey: `cart-reminder:${order.id}`,
          recipient: {
            userId: order.userId || undefined,
            name: order.guestName || "there",
            phone,
            country: order.country || null,
          },
          data: {
            customerName: order.guestName || "there",
            orderId: (order as any).orderNumber || formatOrderCode(order.id) || order.id,
            total: `${sym}${order.totalAmount}`,
          },
        }).catch((err: unknown) =>
          logger.error({ err, orderId: order.id }, "[SHOP_CRON] Failed to dispatch cart_reminder")
        );
      }
    } catch (error) {
      logger.error({ err: error }, "[SHOP_CRON] Error in abandoned checkout cart_reminder job");
    }
  });
}
