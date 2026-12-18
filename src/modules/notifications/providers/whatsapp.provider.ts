import { env } from "../../../config/env.js";
import { logger } from "../../../config/logger.js";
import { normalizePhoneE164 } from "../../../common/utils/phone.js";
import type { ProviderSendResult } from "../notifications.types.js";

export interface SendWhatsAppTemplatePayload {
  phone: string;
  country?: string | null;
  templateName: string;
  templateParams?: string[];
  templateVariables?: Record<string, string>;
  languageCode?: string;
  idempotencyKey?: string;
  optIn?: {
    source: string;
    wording: string;
  };
}

interface KonnectlyMessageResponse {
  data?: {
    id?: string;
    status?: string;
    wa_message_id?: string | null;
    cost?: number | null;
    error?: string | null;
  };
  error?: {
    code?: string;
    message?: string;
    next?: string;
  };
}

const REQUEST_TIMEOUT_MS = 10_000;

function toKonnectlyVariables(
  params?: string[],
  explicitVariables?: Record<string, string>
): Record<string, string> | undefined {
  if (explicitVariables && Object.keys(explicitVariables).length > 0) {
    return explicitVariables;
  }
  if (!params || params.length === 0) {
    return undefined;
  }
  const variables: Record<string, string> = {};
  params.forEach((value, idx) => {
    variables[String(idx + 1)] = value ?? "";
  });
  return variables;
}

class WhatsAppProviderImpl {
  async sendTemplate(payload: SendWhatsAppTemplatePayload): Promise<ProviderSendResult> {
    const rawPhone = payload.phone?.trim();
    if (!rawPhone) {
      logger.warn({ templateName: payload.templateName }, "[WHATSAPP] Phone number not provided; skipping.");
      return { success: false, skipped: true, error: "Phone number not provided", retryable: false };
    }

    const apiKey = (env.KONNECTLY_API_KEY || process.env.KONNECTLY_API_KEY)?.trim();
    if (!apiKey || apiKey.includes("your_konnectly_api_key_here")) {
      logger.warn(
        { templateName: payload.templateName, to: rawPhone },
        "[WHATSAPP] Konnectly API key not configured or placeholder detected; skipping."
      );
      return {
        success: false,
        skipped: true,
        error: "Konnectly API key not configured",
        retryable: false,
      };
    }

    const normalizedPhone = normalizePhoneE164(rawPhone, payload.country);
    if (!normalizedPhone) {
      return { success: false, skipped: true, error: "Invalid phone number", retryable: false };
    }

    const rawBaseUrl = (
      env.KONNECTLY_BASE_URL ||
      process.env.KONNECTLY_BASE_URL ||
      "https://app.konnectly.ai/v1"
    ).replace(/\/$/, "");
    const baseUrl = rawBaseUrl.endsWith("/v1") ? rawBaseUrl : `${rawBaseUrl}/v1`;
    const url = `${baseUrl}/messages`;

    const variables = toKonnectlyVariables(payload.templateParams, payload.templateVariables);
    const body: Record<string, unknown> = {
      to: normalizedPhone,
      type: "template",
      template: {
        name: payload.templateName,
        language: payload.languageCode || "en",
        ...(variables ? { variables } : {}),
      },
      ...(payload.optIn ? { opt_in: payload.optIn } : {}),
    };

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };
    if (payload.idempotencyKey) {
      headers["Idempotency-Key"] = payload.idempotencyKey;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      logger.info(
        { to: normalizedPhone, templateName: payload.templateName, variables },
        "[WHATSAPP] Sending template message via Konnectly"
      );

      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: KonnectlyMessageResponse | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as KonnectlyMessageResponse) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const errDetail = parsed?.error?.message
          ? `${parsed.error.code ? `[${parsed.error.code}] ` : ""}${parsed.error.message}`
          : rawText;

        logger.error(
          { status: response.status, error: errDetail, templateName: payload.templateName, retryable },
          "[WHATSAPP] Konnectly API error"
        );
        return {
          success: false,
          error: `HTTP ${response.status}: ${errDetail}`,
          retryable,
        };
      }

      const msgData = parsed?.data;
      if (msgData?.error || msgData?.status === "failed") {
        const errMsg = msgData.error || "Konnectly returned failed message status";
        logger.error({ msgData, templateName: payload.templateName }, "[WHATSAPP] Konnectly message failed");
        return {
          success: false,
          providerMessageId: msgData?.wa_message_id || msgData?.id,
          error: errMsg,
          retryable: false,
        };
      }

      const providerMessageId = msgData?.wa_message_id || msgData?.id;
      logger.info(
        { providerMessageId, status: msgData?.status, templateName: payload.templateName },
        "[WHATSAPP] Template message sent via Konnectly"
      );
      return {
        success: true,
        providerMessageId,
      };
    } catch (error: any) {
      const isAbort = error?.name === "AbortError";
      logger.error(
        { err: error, templateName: payload.templateName, isAbort },
        "[WHATSAPP] Exception while calling Konnectly API"
      );
      return {
        success: false,
        error: isAbort ? `Request timed out after ${REQUEST_TIMEOUT_MS}ms` : error?.message || String(error),
        retryable: true,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const WhatsAppProvider = new WhatsAppProviderImpl();
