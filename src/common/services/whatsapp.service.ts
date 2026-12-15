import { prisma } from "../../db/client.js";
import { maySendOrderWhatsApp,suppressionHash } from "../../modules/support/message-policy.js";
import { logger } from "../../config/logger.js";
import { normalizePhone } from "../utils/phone.js";

interface SendTemplateResponse {
  success?: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Generic helper to send a template message via WhatsApp Panel API
 */
async function sendWhatsAppTemplate(
  phone: string,
  templateName: string,
  templateParams: string[]
): Promise<SendTemplateResponse | null> {
  try {
    if (!phone) {
      logger.warn("[WHATSAPP] Phone number not provided, skipping WhatsApp trigger.");
      return null;
    }

    const normalized = normalizePhone(phone);
    const approvedProvider = process.env.FAMILY_VERIFICATION_PROVIDER;
    const suppressionSecret = process.env.COMMUNICATIONS_SUPPRESSION_SECRET;
    if (process.env.ENABLE_APPROVED_WHATSAPP_ORDER_UPDATES !== "true" ||
        !approvedProvider || approvedProvider==="local-test" || !suppressionSecret || suppressionSecret.length<32) return null;
    const user = await prisma.user.findUnique({where:{phone:normalized},
      select:{id:true,phone:true,email:true,role:true,accountStatus:true,parentConsent:true,notifyOrderUpdates:true,familyAuthority:true}});
    const channel = "WHATSAPP";
    const contactHash = suppressionHash(channel,normalized,suppressionSecret);
    const suppression = await prisma.channelSuppression.findUnique({where:{channel_contactHash:{channel,contactHash}}});
    if (!maySendOrderWhatsApp(user,approvedProvider,Boolean(suppression))) return null;
    const apiKey = process.env.WHATSAPP_API_KEY;
    const sessionId = process.env.WHATSAPP_SESSION_ID;

    // Check if configuration is available
    if (!apiKey || !sessionId || apiKey.includes("your_whatsapp_api_key_here") || sessionId.includes("your_whatsapp_session_id_here")) {
      logger.warn(
        { templateName },
        "[WHATSAPP] WhatsApp credentials not configured or placeholder detected in environment variables. Trigger skipped."
      );
      return null;
    }

    const cleanPhone = normalized.replace(/^\+/, "");

    const baseUrl = process.env.WHATSAPP_BASE_URL || "https://wa.optimml.com";
    const url = `${baseUrl}/api/project/v1/messages/send-template`;
    const payload = {
      sessionId,
      to: cleanPhone,
      templateName,
      languageCode: "en",
      templateParams,
    };



    const response = await fetch(url, {
      method: "POST",
      headers: {
        "X-API-Key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      logger.error(
        { status: response.status, templateName },
        "[WHATSAPP] Failed to send template message via WhatsApp API"
      );
      return { success: false, error: "Delivery unavailable" };
    }

    const data = await response.json() as any;

    return { success: true, messageId: data?.messageId || data?.id };
  } catch (error: any) {
    logger.error({ templateName }, "[WHATSAPP] Exception occurred while sending WhatsApp message");
    return { success: false, error: "Delivery unavailable" };
  }
}

/**
 * Trigger WhatsApp notification for Order Confirmation
 */
export async function sendOrderConfirmationWhatsApp(
  phone: string,
  data: {
    customerName: string;
    orderId: string;
    bookTitle: string;
    address: string;
  }
) {
  const templateName = process.env.WHATSAPP_TEMPLATE_ORDER_CONFIRMATION || "order_confirmation";
  const params = [
    data.customerName || "Customer",
    data.orderId,
    "Your order",
    "See your order details after signing in",
  ];
  return sendWhatsAppTemplate(phone, templateName, params);
}

/**
 * Trigger WhatsApp notification for Shipped Order
 */
export async function sendOrderShippedWhatsApp(
  phone: string,
  data: {
    customerName: string;
    orderId: string;
    trackUrl: string;
    deliveryDate: string;
  }
) {
  const templateName = process.env.WHATSAPP_TEMPLATE_ORDER_SHIPPED || "order_shipped";
  const params = [
    data.customerName || "Customer",
    data.orderId,
    data.trackUrl || "https://infano.care/login",
    data.deliveryDate,
  ];
  return sendWhatsAppTemplate(phone, templateName, params);
}

/**
 * Trigger WhatsApp notification for Delivered Order
 */
export async function sendOrderDeliveredWhatsApp(
  phone: string,
  data: {
    customerName: string;
    orderId: string;
    feedbackUrl: string;
  }
) {
  const templateName = process.env.WHATSAPP_TEMPLATE_ORDER_DELIVERED || "order_delivered";
  const params = [
    data.customerName || "Customer",
    data.orderId,
    data.feedbackUrl || "https://infano.care/store/track",
  ];
  return sendWhatsAppTemplate(phone, templateName, params);
}
