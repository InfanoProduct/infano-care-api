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
  const result = await WhatsAppProvider.sendEvent({
    event: "order.placed",
    phone,
    name: data.customerName || "Customer",
    eventId: `order-placed:${data.orderId}`,
    data: {
      parent_name: data.customerName || "Customer",
      order_id: data.orderId,
      book_title: data.bookTitle,
      shipping_address: data.address,
    },
  });
  return result.skipped ? null : { success: result.success, messageId: result.providerMessageId, error: result.error };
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
  const result = await WhatsAppProvider.sendEvent({
    event: "order.shipped",
    phone,
    name: data.customerName || "Customer",
    eventId: `order-shipped:${data.orderId}`,
    data: {
      parent_name: data.customerName || "Customer",
      order_id: data.orderId,
      tracking_url: data.trackUrl || "https://infano.care/login",
      delivery_date: data.deliveryDate,
    },
  });
  return result.skipped ? null : { success: result.success, messageId: result.providerMessageId, error: result.error };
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
  const result = await WhatsAppProvider.sendEvent({
    event: "order.delivered",
    phone,
    name: data.customerName || "Customer",
    eventId: `order-delivered:${data.orderId}`,
    data: {
      parent_name: data.customerName || "Customer",
      order_id: data.orderId,
      view_order_url: data.feedbackUrl || "https://infano.care/store/track",
    },
  });
  return result.skipped ? null : { success: result.success, messageId: result.providerMessageId, error: result.error };
}
