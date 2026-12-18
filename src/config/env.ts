import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  PG_SSL: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  ALLOWED_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  SMS_PROVIDER: z.string().optional().default("mock"),
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_TEMPLATE_ID: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  TWOFACTOR_API_KEY: z.string().optional(),
  GRAYLOG_HOST: z.string().optional(),
  GRAYLOG_PORT: z.coerce.number().int().positive().optional().default(12201),
  LOG_DRIVER: z.enum(["pretty", "gelf", "json"]).optional().default("pretty"),
  CRYPTO_KEY: z.string().length(64).default("0".repeat(64)), // 32 bytes in hex
  JWT_ACCESS_SECRET: z.string().default("infano_access_secret_dev"),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  PAYPAL_CLIENT_ID: z.string().optional(),
  PAYPAL_CLIENT_SECRET: z.string().optional(),
  PAYPAL_WEBHOOK_ID: z.string().optional(), // From PayPal Developer Dashboard after webhook registration
  PAYPAL_MODE: z.enum(["sandbox", "live", "production"]).optional().default("sandbox"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  // Email (SMTP) configuration
  BREVO_SMTP_USER: z.string().optional(),
  BREVO_SMTP_KEY: z.string().optional(),
  MAILJET_API_KEY: z.string().optional(),
  MAILJET_SECRET_KEY: z.string().optional(),
  GMAIL_USER: z.string().optional(),
  GMAIL_PASS: z.string().optional(),
  MAIL_FROM: z.string().optional().default("hello@infano.care"),
  IMAGE_BASE_URL: z.string().optional().default("https://api.infano.care/uploads"),
  APP_URL: z.string().optional().default("https://api.infano.care"),

  // WhatsApp (Konnectly) configuration
  KONNECTLY_BASE_URL: z.string().optional().default("https://app.konnectly.ai/v1"),
  KONNECTLY_API_KEY: z.string().optional(),
  KONNECTLY_WEBHOOK_SECRET: z.string().optional(),
  WHATSAPP_TEMPLATE_ORDER_CONFIRMATION: z.string().optional().default("order_confirmation"),
  WHATSAPP_TEMPLATE_ORDER_SHIPPED: z.string().optional().default("order_shipped"),
  WHATSAPP_TEMPLATE_ORDER_DELIVERED: z.string().optional().default("order_delivered"),
  WHATSAPP_TEMPLATE_DEMO_BOOKED: z.string().optional(),
  WHATSAPP_TEMPLATE_PROGRAM_ENROLLED: z.string().optional(),
  WHATSAPP_TEMPLATE_SESSION_SCHEDULED: z.string().optional(),
  WHATSAPP_TEMPLATE_SESSION_RESCHEDULED: z.string().optional(),
  WHATSAPP_TEMPLATE_SESSION_REMINDER_15M: z.string().optional(),
  WHATSAPP_TEMPLATE_CRISIS_ALERT: z.string().optional(),
  WHATSAPP_TEMPLATE_WEEKLY_SUMMARY: z.string().optional(),
  WHATSAPP_TEMPLATE_LESSON_NUDGE: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);

export const isProd = env.NODE_ENV === "production";
