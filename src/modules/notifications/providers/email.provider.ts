import nodemailer from "nodemailer";
import { env } from "../../../config/env.js";
import { logger } from "../../../config/logger.js";
import type { ProviderSendResult } from "../notifications.types.js";

export interface SendEmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
}

const TRANSIENT_SMTP_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ESOCKET",
]);

class EmailProviderImpl {
  private transporter: nodemailer.Transporter | null = null;
  private resolvedFrom: string | null = null;

  private getTransport(): { transporter: nodemailer.Transporter; mailFrom: string } | null {
    if (this.transporter && this.resolvedFrom) {
      return { transporter: this.transporter, mailFrom: this.resolvedFrom };
    }

    const brevoUser = env.BREVO_SMTP_USER || process.env.BREVO_SMTP_USER;
    const brevoKey = env.BREVO_SMTP_KEY || process.env.BREVO_SMTP_KEY;
    const mailjetApiKey = env.MAILJET_API_KEY || process.env.MAILJET_API_KEY;
    const mailjetSecretKey = env.MAILJET_SECRET_KEY || process.env.MAILJET_SECRET_KEY;
    const gmailUser = env.GMAIL_USER || process.env.GMAIL_USER;
    const gmailPass = env.GMAIL_PASS || process.env.GMAIL_PASS;
    let mailFrom = env.MAIL_FROM || process.env.MAIL_FROM || "hello@infano.care";

    const timeoutOpts = {
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    };

    if (brevoUser && brevoKey) {
      this.transporter = nodemailer.createTransport({
        host: "smtp-relay.brevo.com",
        port: 587,
        secure: false,
        auth: { user: brevoUser, pass: brevoKey },
        ...timeoutOpts,
      });
    } else if (gmailUser && gmailPass) {
      this.transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: gmailUser, pass: gmailPass },
        ...timeoutOpts,
      });
      // Always persist Gmail sender address alongside the cached transporter
      mailFrom = gmailUser;
    } else if (mailjetApiKey && mailjetSecretKey) {
      this.transporter = nodemailer.createTransport({
        host: "in-v3.mailjet.com",
        port: 587,
        secure: false,
        auth: { user: mailjetApiKey, pass: mailjetSecretKey },
        ...timeoutOpts,
      });
    } else {
      return null;
    }

    this.resolvedFrom = mailFrom;
    return { transporter: this.transporter, mailFrom: this.resolvedFrom };
  }

  /**
   * Resets cached transport (useful in tests or after runtime config changes).
   */
  resetTransport(): void {
    this.transporter = null;
    this.resolvedFrom = null;
  }

  async send(payload: SendEmailPayload): Promise<ProviderSendResult> {
    const to = payload.to?.trim();
    if (!to) {
      return { success: false, skipped: true, error: "Recipient email is empty", retryable: false };
    }

    const transport = this.getTransport();
    if (!transport) {
      logger.warn({ to, subject: payload.subject }, "[EMAIL] No email credentials configured; skipping send.");
      return {
        success: false,
        skipped: true,
        error: "No email credentials configured",
        retryable: false,
      };
    }

    try {
      const fromStr = transport.mailFrom.includes("<")
        ? transport.mailFrom
        : `"Infano Care" <${transport.mailFrom}>`;

      const info = await transport.transporter.sendMail({
        from: fromStr,
        to,
        subject: payload.subject,
        text: payload.text || "",
        html: payload.html,
        headers: payload.headers,
      });

      logger.info({ to, messageId: info.messageId, subject: payload.subject }, "[EMAIL] Email sent successfully");
      return {
        success: true,
        providerMessageId: info.messageId,
      };
    } catch (error: any) {
      const code = error?.code as string | undefined;
      const responseCode = Number(error?.responseCode || 0);
      const retryable =
        (code ? TRANSIENT_SMTP_CODES.has(code) : false) ||
        responseCode === 421 ||
        responseCode >= 450 && responseCode < 500;

      logger.error(
        { err: error, to, subject: payload.subject, code, responseCode, retryable },
        "[EMAIL] Failed to send email via SMTP"
      );

      return {
        success: false,
        error: error?.message || String(error),
        retryable,
      };
    }
  }
}

export const EmailProvider = new EmailProviderImpl();
