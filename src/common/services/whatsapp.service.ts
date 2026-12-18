import { WhatsAppProvider } from "../../modules/notifications/providers/whatsapp.provider.js";

interface SendTemplateResponse {
  success?: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Generic helper to send a template message via WhatsApp Panel API
 */
export async function sendWhatsAppTemplate(
  phone: string,
  templateName: string,
  templateParams: string[]
): Promise<SendTemplateResponse | null> {
  const result = await WhatsAppProvider.sendTemplate({
    phone,
    templateName,
    templateParams,
  });

  if (result.skipped) {
    return null;
  }

  return {
    success: result.success,
    messageId: result.providerMessageId,
    error: result.error,
  };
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
    data.bookTitle,
    data.address,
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
