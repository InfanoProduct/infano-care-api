import { env } from "../../../config/env.js";
import { logger } from "../../../config/logger.js";
import { normalizePhoneE164 } from "../../../common/utils/phone.js";
import type { ProviderSendResult } from "../notifications.types.js";

export interface SendWhatsAppEventPayload {
  event: string;
  phone: string;
  country?: string | null;
  name?: string;
  email?: string | null;
  eventId?: string;
  data?: Record<string, unknown>;
  optIn?: {
    source: string;
    wording: string;
  };
}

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

interface KonnectlyEventResponse {
  data?: {
    id?: string;
    event?: string;
    contact_id?: string;
    flows_started?: number;
    duplicate?: boolean;
    warning?: string;
  };
  error?: {
    code?: string;
    message?: string;
    next?: string;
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

function getKonnectlyConfig(): { apiKey: string; baseUrl: string } | null {
  const apiKey = (env.KONNECTLY_API_KEY || process.env.KONNECTLY_API_KEY)?.trim();
  if (!apiKey || apiKey.includes("your_konnectly_api_key_here")) {
    return null;
  }

  const rawBaseUrl = (
    env.KONNECTLY_BASE_URL ||
    process.env.KONNECTLY_BASE_URL ||
    "https://app.konnectly.ai/v1"
  ).replace(/\/$/, "");
  const baseUrl = rawBaseUrl.endsWith("/v1") ? rawBaseUrl : `${rawBaseUrl}/v1`;
  return { apiKey, baseUrl };
}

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
  /**
   * Triggers a Konnectly Flow via POST /v1/events (no template IDs required in backend).
   */
  async sendEvent(payload: SendWhatsAppEventPayload): Promise<ProviderSendResult> {
    const rawPhone = payload.phone?.trim();
    if (!rawPhone) {
      logger.warn({ event: payload.event }, "[WHATSAPP] Phone number not provided; skipping.");
      return { success: false, skipped: true, error: "Phone number not provided", retryable: false };
    }

    const config = getKonnectlyConfig();
    if (!config) {
      logger.warn(
        { event: payload.event, to: rawPhone },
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

    const url = `${config.baseUrl}/events`;
    const body: Record<string, unknown> = {
      event: payload.event,
      phone: normalizedPhone,
      ...(payload.name ? { name: payload.name } : {}),
      ...(payload.email ? { email: payload.email } : {}),
      ...(payload.eventId ? { event_id: payload.eventId } : {}),
      ...(payload.data ? { data: payload.data } : {}),
      ...(payload.optIn ? { opt_in: payload.optIn } : {}),
    };

    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    };
    if (payload.eventId) {
      headers["Idempotency-Key"] = payload.eventId;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      logger.info({ to: normalizedPhone, event: payload.event, eventId: payload.eventId }, "[WHATSAPP] Triggering Konnectly event");

      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: KonnectlyEventResponse | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as KonnectlyEventResponse) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const errDetail = parsed?.error?.message
          ? `${parsed.error.code ? `[${parsed.error.code}] ` : ""}${parsed.error.message}`
          : rawText;

        logger.error(
          { status: response.status, error: errDetail, event: payload.event, retryable },
          "[WHATSAPP] Konnectly /v1/events error"
        );
        return {
          success: false,
          error: `HTTP ${response.status}: ${errDetail}`,
          retryable,
        };
      }

      const evtData = parsed?.data;
      if (evtData?.warning) {
        logger.warn({ event: payload.event, warning: evtData.warning }, "[WHATSAPP] Konnectly event warning");
      }

      if (evtData?.flows_started === 0) {
        const reason = evtData.warning
          ? `Konnectly started 0 flows for "${payload.event}": ${evtData.warning}`
          : `Konnectly started 0 flows for "${payload.event}" (check that an active flow is subscribed to this event)`;
        logger.error(
          { eventId: evtData?.id, event: payload.event, warning: evtData?.warning },
          "[WHATSAPP] Konnectly event triggered 0 flows"
        );
        return {
          success: false,
          providerMessageId: evtData?.id,
          error: reason,
          retryable: false,
        };
      }

      logger.info(
        { eventId: evtData?.id, event: payload.event, flowsStarted: evtData?.flows_started },
        "[WHATSAPP] Konnectly event triggered"
      );
      return {
        success: true,
        providerMessageId: evtData?.id,
      };
    } catch (error: any) {
      const isAbort = error?.name === "AbortError";
      logger.error(
        { err: error, event: payload.event, isAbort },
        "[WHATSAPP] Exception while calling Konnectly /v1/events"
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

  /**
   * Direct template send via POST /v1/messages (kept for explicit template callers).
   */
  async sendTemplate(payload: SendWhatsAppTemplatePayload): Promise<ProviderSendResult> {
    const rawPhone = payload.phone?.trim();
    if (!rawPhone) {
      logger.warn({ templateName: payload.templateName }, "[WHATSAPP] Phone number not provided; skipping.");
      return { success: false, skipped: true, error: "Phone number not provided", retryable: false };
    }

    const config = getKonnectlyConfig();
    if (!config) {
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

    const url = `${config.baseUrl}/messages`;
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
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    };
    if (payload.idempotencyKey) {
      headers["Idempotency-Key"] = payload.idempotencyKey;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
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
        return { success: false, error: `HTTP ${response.status}: ${errDetail}`, retryable };
      }

      const msgData = parsed?.data;
      if (msgData?.error || msgData?.status === "failed") {
        return {
          success: false,
          providerMessageId: msgData?.wa_message_id || msgData?.id,
          error: msgData.error || "Konnectly returned failed message status",
          retryable: false,
        };
      }

      return {
        success: true,
        providerMessageId: msgData?.wa_message_id || msgData?.id,
      };
    } catch (error: any) {
      const isAbort = error?.name === "AbortError";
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
