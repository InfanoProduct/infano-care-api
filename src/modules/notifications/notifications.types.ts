export type NotificationChannel = "EMAIL" | "WHATSAPP";

export type NotificationCategory = "TRANSACTIONAL" | "MARKETING" | "SAFETY";

export interface NotificationRecipient {
  userId?: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
}

export interface ProviderSendResult {
  success: boolean;
  skipped?: boolean;
  providerMessageId?: string;
  error?: string;
  retryable?: boolean;
}

export interface ChannelDispatchResult {
  channel: NotificationChannel;
  result: ProviderSendResult;
}

export interface DispatchSummary {
  eventType: NotificationEventType;
  idempotencyKey?: string;
  deduplicated?: boolean;
  results: ChannelDispatchResult[];
}

export type NotificationEventType =
  | "ORDER_PLACED"
  | "ORDER_SHIPPED"
  | "ORDER_OUT_FOR_DELIVERY"
  | "ORDER_DELIVERED"
  | "CART_REMINDER"
  | "DEMO_BOOKED"
  | "PROGRAM_ENROLLED"
  | "SESSION_SCHEDULED"
  | "SESSION_RESCHEDULED"
  | "SESSION_REMINDER_15M"
  | "AUTH_OTP"
  | "CONSENT_REQUEST"
  | "SUPPORT_TICKET_CREATED"
  | "SUPPORT_TICKET_REPLY"
  | "SUPPORT_TICKET_RESOLVED"
  | "CRISIS_ALERT"
  | "WEEKLY_PARENT_SUMMARY"
  | "LESSON_NUDGE";

export type NotificationEvent =
  | {
      type: "ORDER_PLACED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        parentName: string;
        orderId: string;
        orderDate: string;
        shippingAddress?: { name: string; full_address: string };
        paymentMethod: string;
        orderItems: {
          title: string;
          quantity: number;
          price: string;
          unit_price?: string;
          image_url?: string;
        }[];
        subtotal: string;
        discount?: string;
        hasDiscount?: boolean;
        total: string;
        deliveryCharge: string;
        hasDeliveryCharge?: boolean;
        isFreeDelivery?: boolean;
        trackOrderUrl: string;
        viewOrderUrl?: string;
        productTitle: string;
        hasPhysicalItems?: boolean;
        hasDigitalItems?: boolean;
      };
    }
  | {
      type: "ORDER_SHIPPED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        parentName: string;
        orderId: string;
        courierName: string;
        trackingId: string;
        hasAwb?: boolean;
        deliveryDate: string;
        shippingAddress: { name: string; full_address: string };
        orderItems: { title: string; quantity: number; image_url?: string }[];
        trackOrderUrl: string;
        trackingUrl?: string | null;
      };
    }
  | {
      type: "ORDER_OUT_FOR_DELIVERY";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        parentName: string;
        orderId: string;
      };
    }
  | {
      type: "CART_REMINDER";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        customerName: string;
        orderId: string;
        total?: string;
      };
    }
  | {
      type: "ORDER_DELIVERED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        parentName: string;
        orderId: string;
        deliveryDate: string;
        orderItems: { title: string; quantity: number; image_url?: string }[];
        viewOrderUrl: string;
        exploreUrl: string;
      };
    }
  | {
      type: "DEMO_BOOKED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        parentName: string;
        phone: string;
        email?: string;
        slotDate: string;
        slotTime: string;
        comment?: string;
        amount?: number | string;
        paymentId?: string;
        programs?: { title: string; duration: string; thumbnailUrl?: string }[];
      };
    }
  | {
      type: "PROGRAM_ENROLLED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        recipientName: string;
        programTitle: string;
        programTagline?: string;
        duration?: string;
        batchName?: string;
      };
    }
  | {
      type: "SESSION_SCHEDULED" | "SESSION_RESCHEDULED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        recipientName: string;
        programTitle: string;
        sessionTitle?: string;
        batchName?: string;
        formattedDate: string;
        formattedTime: string;
        expertName?: string;
        meetLink?: string;
      };
    }
  | {
      type: "SESSION_REMINDER_15M";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        recipientName: string;
        programTitle?: string;
        counterpartName: string;
        meetLink?: string;
      };
    }
  | {
      type: "AUTH_OTP";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        otp: string;
      };
    }
  | {
      type: "CONSENT_REQUEST";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        displayName: string;
        approvalUrl: string;
        privacyUrl: string;
      };
    }
  | {
      type: "SUPPORT_TICKET_CREATED" | "SUPPORT_TICKET_REPLY" | "SUPPORT_TICKET_RESOLVED";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        ticketCode: string;
        subject: string;
        customerName?: string;
        extraBody?: string;
      };
    }
  | {
      type: "CRISIS_ALERT";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        teenName: string;
        sourceLabel: string;
      };
    }
  | {
      type: "WEEKLY_PARENT_SUMMARY" | "LESSON_NUDGE";
      category?: NotificationCategory;
      idempotencyKey?: string;
      channels?: NotificationChannel[];
      recipient: NotificationRecipient;
      data: {
        parentName: string;
        learnerName: string;
        summaryText?: string;
      };
    };
