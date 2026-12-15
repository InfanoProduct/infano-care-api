import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  ENFORCE_HTTPS: z.enum(["true","false"]).optional().transform(value=>value===undefined ? process.env.NODE_ENV==="production" : value==="true"),
  TRUST_PROXY_CIDRS: z.string().default("").transform(value=>value.split(",").map(part=>part.trim()).filter(Boolean)),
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
  CRYPTO_KEY: z.string().regex(/^[a-f0-9]{64}$/i).default("0".repeat(64)), // 32 bytes in hex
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
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);

export const isProd = env.NODE_ENV === "production";

if (isProd) {
  if (/^0+$/.test(env.CRYPTO_KEY)) throw new Error("Configure a production encryption key.");
  if (!env.ALLOWED_ORIGINS.length) throw new Error("Configure ALLOWED_ORIGINS before starting the production API.");
  const secrets = ["JWT_ACCESS_SECRET","JWT_REFRESH_SECRET","JWT_TEMP_SECRET","CONSENT_JWT_SECRET"] as const;
  for (const name of secrets) {
    const value = process.env[name]?.trim();
    if (!value || value.length < 32 || /^(?:infano_.*_dev|your_|change[-_]?me)/i.test(value)) {
      throw new Error(name + " must be configured with a strong production secret.");
    }
  }
  if (new Set(secrets.map(name=>process.env[name]?.trim())).size !== secrets.length) {
    throw new Error("Use distinct secrets for access, refresh, temporary and consent tokens.");
  }
}
