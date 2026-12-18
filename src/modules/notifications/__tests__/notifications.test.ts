import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@localhost:5432/infano_test";
process.env.REDIS_URL ??= "memory";
process.env.NODE_ENV ??= "test";

const { normalizePhoneE164 } = await import("../../../common/utils/phone.js");
const { WhatsAppProvider } = await import("../providers/whatsapp.provider.js");
const { NotificationDispatcher, verifyUnsubscribeToken } = await import("../notifications.service.js");
const { NotificationsController } = await import("../notifications.controller.js");
const { prisma } = await import("../../../db/client.js");
const { env } = await import("../../../config/env.js");

test("normalizePhoneE164 handles Indian and international numbers", () => {
  assert.equal(normalizePhoneE164("9876543210"), "+919876543210");
  assert.equal(normalizePhoneE164("09876543210"), "+919876543210");
  assert.equal(normalizePhoneE164("+919876543210"), "+919876543210");
  assert.equal(normalizePhoneE164("4155551234", "US"), "+14155551234");
  assert.equal(normalizePhoneE164("07700900123", "GB"), "+447700900123");
  assert.equal(normalizePhoneE164("+447700900123", "US"), "+447700900123");
});

test("WhatsAppProvider skips when KONNECTLY_API_KEY is missing", async () => {
  const prev = env.KONNECTLY_API_KEY;
  env.KONNECTLY_API_KEY = undefined;
  delete process.env.KONNECTLY_API_KEY;

  const res = await WhatsAppProvider.sendTemplate({
    phone: "9876543210",
    templateName: "order_confirmation",
    templateParams: ["Asha", "ORD-1", "Book", "Delhi"],
  });

  assert.equal(res.success, false);
  assert.equal(res.skipped, true);

  env.KONNECTLY_API_KEY = prev;
});

test("WhatsAppProvider.sendEvent triggers Konnectly /v1/events and classifies errors", async () => {
  const prevKey = env.KONNECTLY_API_KEY;
  env.KONNECTLY_API_KEY = "ok_test_key";

  const originalFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        data: { id: "evt_123", event: "order.shipped", contact_id: "c_1", flows_started: 1 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const okRes = await WhatsAppProvider.sendEvent({
      event: "order.shipped",
      phone: "9876543210",
      name: "Asha",
      email: "asha@example.com",
      eventId: "order-shipped:100:WHATSAPP",
      data: {
        order_id: "INF-100",
        tracking_url: "https://track.example.com",
      },
    });

    assert.equal(okRes.success, true);
    assert.equal(okRes.providerMessageId, "evt_123");
    assert.equal(capturedUrl, "https://app.konnectly.ai/v1/events");

    const headers = capturedInit?.headers as Record<string, string>;
    assert.equal(headers["Authorization"], "Bearer ok_test_key");
    assert.equal(headers["Idempotency-Key"], "order-shipped:100:WHATSAPP");

    const parsedBody = JSON.parse(String(capturedInit?.body));
    assert.equal(parsedBody.event, "order.shipped");
    assert.equal(parsedBody.phone, "+919876543210");
    assert.equal(parsedBody.name, "Asha");
    assert.equal(parsedBody.email, "asha@example.com");
    assert.equal(parsedBody.event_id, "order-shipped:100:WHATSAPP");
    assert.deepEqual(parsedBody.data, {
      order_id: "INF-100",
      tracking_url: "https://track.example.com",
    });

    // 429 should be retryable
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { code: "rate_limited", message: "Slow down" } }), {
        status: 429,
      })) as typeof fetch;

    const rateRes = await WhatsAppProvider.sendEvent({
      event: "order.shipped",
      phone: "9876543210",
    });
    assert.equal(rateRes.success, false);
    assert.equal(rateRes.retryable, true);

    // 404 should not be retryable
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { code: "not_found", message: "Flow missing" } }), {
        status: 404,
      })) as typeof fetch;

    const notFoundRes = await WhatsAppProvider.sendEvent({
      event: "unknown.event",
      phone: "9876543210",
    });
    assert.equal(notFoundRes.success, false);
    assert.equal(notFoundRes.retryable, false);
  } finally {
    globalThis.fetch = originalFetch;
    env.KONNECTLY_API_KEY = prevKey;
  }
});

test("NotificationDispatcher enforces opt-out preferences and idempotency", async () => {
  const prevFindUser = prisma.user.findUnique;
  const prevFindLog = prisma.notificationDeliveryLog.findUnique;
  const prevCreateLog = prisma.notificationDeliveryLog.create;
  const prevUpdateLog = prisma.notificationDeliveryLog.update;

  const createdLogs: any[] = [];

  (prisma.user as any).findUnique = async () => ({
    notifyOrderUpdates: false,
    marketingOptIn: false,
    whatsappWeeklySummary: false,
    whatsappLessonNudge: false,
  });
  (prisma.notificationDeliveryLog as any).findUnique = async () => null;
  (prisma.notificationDeliveryLog as any).create = async ({ data }: any) => {
    createdLogs.push(data);
    return { id: `log_${createdLogs.length}` };
  };
  (prisma.notificationDeliveryLog as any).update = async () => ({});

  try {
    const summary = await NotificationDispatcher.dispatch({
      type: "ORDER_DELIVERED",
      idempotencyKey: "test-optout-order-1",
      recipient: {
        userId: "user_optout_1",
        name: "Parent",
        email: "parent@example.com",
        phone: "9876543210",
      },
      data: {
        parentName: "Parent",
        orderId: "ORD123",
        deliveryDate: "17 Dec",
        orderItems: [],
        viewOrderUrl: "https://infano.care/store/track",
        exploreUrl: "https://infano.care/explore",
      },
    });

    assert.equal(summary.results.length, 2);
    assert.equal(summary.results[0]?.result.skipped, true);
    assert.equal(summary.results[1]?.result.skipped, true);
    assert.equal(createdLogs.filter((l) => l.status === "SKIPPED_OPT_OUT").length, 2);
  } finally {
    (prisma.user as any).findUnique = prevFindUser;
    (prisma.notificationDeliveryLog as any).findUnique = prevFindLog;
    (prisma.notificationDeliveryLog as any).create = prevCreateLog;
    (prisma.notificationDeliveryLog as any).update = prevUpdateLog;
  }
});

test("Konnectly webhook verifies HMAC signature and processes status + opt-out", async () => {
  const prevSecret = env.KONNECTLY_WEBHOOK_SECRET;
  env.KONNECTLY_WEBHOOK_SECRET = "whsec_test_123";

  const prevFindFirst = prisma.notificationDeliveryLog.findFirst;
  const prevUpdateLog = prisma.notificationDeliveryLog.update;
  const prevUpdateUsers = prisma.user.updateMany;

  let updatedStatus: string | undefined;
  let optedOutCalled = false;

  (prisma.notificationDeliveryLog as any).findFirst = async () => ({
    id: "log_1",
    sentAt: new Date(),
  });
  (prisma.notificationDeliveryLog as any).update = async ({ data }: any) => {
    updatedStatus = data.status;
    return {};
  };
  (prisma.user as any).updateMany = async ({ data }: any) => {
    if (data.marketingOptIn === false && data.whatsappWeeklySummary === false) {
      optedOutCalled = true;
    }
    return { count: 1 };
  };

  function makeReqRes(bodyObj: any, opts?: { timestampOffsetSec?: number; badSig?: boolean }) {
    const raw = JSON.stringify(bodyObj);
    const t = Math.floor(Date.now() / 1000) + (opts?.timestampOffsetSec ?? 0);
    const sig = opts?.badSig
      ? "0".repeat(64)
      : crypto.createHmac("sha256", "whsec_test_123").update(`${t}.${raw}`).digest("hex");

    const req: any = {
      rawBody: Buffer.from(raw, "utf-8"),
      header: (name: string) => {
        if (name.toLowerCase() === "x-konnectly-signature") return `t=${t},v1=${sig}`;
        return undefined;
      },
    };
    const resState = { statusCode: 200, body: null as any };
    const res: any = {
      status(code: number) {
        resState.statusCode = code;
        return this;
      },
      json(payload: any) {
        resState.body = payload;
        return this;
      },
    };
    return { req, res, resState };
  }

  try {
    // 1. Invalid signature -> 401
    const bad = makeReqRes({ id: "evt_1", event: "message.status", data: {} }, { badSig: true });
    await NotificationsController.handleKonnectlyWebhook(bad.req, bad.res);
    assert.equal(bad.resState.statusCode, 401);

    // 2. Stale timestamp -> 401
    const stale = makeReqRes({ id: "evt_2", event: "message.status", data: {} }, { timestampOffsetSec: -400 });
    await NotificationsController.handleKonnectlyWebhook(stale.req, stale.res);
    assert.equal(stale.resState.statusCode, 401);

    // 3. Valid message.status -> updates log to DELIVERED
    const delivered = makeReqRes({
      id: "evt_3",
      event: "message.status",
      data: { wa_message_id: "wamid.abc", status: "delivered" },
    });
    await NotificationsController.handleKonnectlyWebhook(delivered.req, delivered.res);
    assert.equal(delivered.resState.statusCode, 200);
    assert.equal(updatedStatus, "DELIVERED");

    // 4. Valid contact.opted_out -> updates User preferences
    const optOut = makeReqRes({
      id: "evt_4",
      event: "contact.opted_out",
      data: { phone: "+919876543210" },
    });
    await NotificationsController.handleKonnectlyWebhook(optOut.req, optOut.res);
    assert.equal(optOut.resState.statusCode, 200);
    assert.equal(optedOutCalled, true);
  } finally {
    env.KONNECTLY_WEBHOOK_SECRET = prevSecret;
    (prisma.notificationDeliveryLog as any).findFirst = prevFindFirst;
    (prisma.notificationDeliveryLog as any).update = prevUpdateLog;
    (prisma.user as any).updateMany = prevUpdateUsers;
  }
});

test("verifyUnsubscribeToken rejects tampered tokens", () => {
  assert.equal(verifyUnsubscribeToken("tampered.token"), null);
});

test("NotificationDispatcher routes ORDER_OUT_FOR_DELIVERY and CART_REMINDER to Konnectly /v1/events", async () => {
  const prevKey = env.KONNECTLY_API_KEY;
  env.KONNECTLY_API_KEY = "ok_test_key";

  const prevFindLog = prisma.notificationDeliveryLog.findUnique;
  const prevCreateLog = prisma.notificationDeliveryLog.create;
  const prevUpdateLog = prisma.notificationDeliveryLog.update;
  const originalFetch = globalThis.fetch;

  const sentEvents: string[] = [];

  (prisma.notificationDeliveryLog as any).findUnique = async () => null;
  (prisma.notificationDeliveryLog as any).create = async () => ({ id: "log_new" });
  (prisma.notificationDeliveryLog as any).update = async () => ({});
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    sentEvents.push(body.event);
    return new Response(JSON.stringify({ data: { id: "evt_ok", flows_started: 1 } }), { status: 200 });
  }) as typeof fetch;

  try {
    await NotificationDispatcher.dispatch({
      type: "ORDER_OUT_FOR_DELIVERY",
      idempotencyKey: "test-ofd-1",
      recipient: { name: "Asha", phone: "9876543210" },
      data: { parentName: "Asha", orderId: "ORD001" },
    });

    await NotificationDispatcher.dispatch({
      type: "CART_REMINDER",
      idempotencyKey: "test-cart-1",
      recipient: { name: "Asha", phone: "9876543210" },
      data: { customerName: "Asha", orderId: "ORD002", total: "₹1099" },
    });

    assert.deepEqual(sentEvents, ["order.out_for_delivery", "cart.reminder"]);
  } finally {
    globalThis.fetch = originalFetch;
    env.KONNECTLY_API_KEY = prevKey;
    (prisma.notificationDeliveryLog as any).findUnique = prevFindLog;
    (prisma.notificationDeliveryLog as any).create = prevCreateLog;
    (prisma.notificationDeliveryLog as any).update = prevUpdateLog;
  }
});
