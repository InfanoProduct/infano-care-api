import crypto from "crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { logger } from "../../config/logger.js";
import { NotificationDispatcher } from "../notifications/notifications.service.js";

import type { Request } from "express";

const CONSENT_JWT_SECRET  = process.env.CONSENT_JWT_SECRET || "infano_consent_secret_dev";
const CONSENT_TOKEN_TTL   = 7 * 24 * 60 * 60; // 7 days in seconds

export function getAppBaseUrl(req?: Request): string {
  // 1. Explicit env variable overrides all
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, "");
  if (process.env.CLIENT_URL) return process.env.CLIENT_URL.replace(/\/$/, "");
  if (process.env.FRONTEND_URL) return process.env.FRONTEND_URL.replace(/\/$/, "");

  // 2. Identify from request host / origin if available
  if (req) {
    const host = (req.get("x-forwarded-host") || req.get("host") || "").toLowerCase();
    const origin = (req.get("origin") || req.get("referer") || "").toLowerCase();

    if (host.includes("api-dev") || host.includes("dev.infano.care") || origin.includes("dev.infano.care")) {
      return "https://dev.infano.care";
    }
    if (host.includes("localhost") || host.includes("127.0.0.1") || origin.includes("localhost")) {
      return "http://localhost:3000";
    }
  }

  // 3. Fallback based on NODE_ENV / SERVER_ENV
  const isDevelopment =
    process.env.NODE_ENV === "development" ||
    process.env.SERVER_ENV === "dev" ||
    process.env.ENVIRONMENT === "development";

  if (isDevelopment) {
    return "https://dev.infano.care";
  }

  // 4. Production default
  return "https://infano.care";
}

// ─── Consent Service ─────────────────────────────────────────────────────────

export class ConsentService {
  // Send COPPA parental consent email
  static async sendConsentEmail(userId: string, parentEmail: string, req?: Request): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new AppError("User not found.", 404);

    // JWT-signed token (7 days)
    const token = jwt.sign({ userId, parentEmail }, CONSENT_JWT_SECRET, { expiresIn: "7d" });
    const expiresAt = new Date(Date.now() + CONSENT_TOKEN_TTL * 1000);

    // Save consent request
    await prisma.consentRequest.create({
      data: {
        userId,
        parentEmail,
        token,
        expiresAt,
        status: "PENDING",
      },
    });

    const appBaseUrl    = getAppBaseUrl(req);
    const approvalUrl   = `${appBaseUrl}/parent/consent/approve?token=${token}`;
    const privacyUrl    = `${appBaseUrl}/privacy`;
    const displayName   = user.profile?.displayName ?? "your daughter";

    await NotificationDispatcher.dispatch({
      type: "CONSENT_REQUEST",
      recipient: {
        userId,
        email: parentEmail,
      },
      data: {
        displayName,
        approvalUrl,
        privacyUrl,
      },
    });
    logger.info({ parentEmail, userId }, "Consent email sent successfully");
  }

  // Get consent status for polling
  static async getConsentStatus(userId: string): Promise<{ status: string }> {
    const latest = await prisma.consentRequest.findFirst({
      where:   { userId },
      orderBy: { sentAt: "desc" },
      select:  { status: true, expiresAt: true },
    });

    if (!latest)              return { status: "not_sent" };
    if (latest.expiresAt < new Date() && latest.status === "PENDING") {
      await prisma.consentRequest.updateMany({ where: { userId, status: "PENDING" }, data: { status: "EXPIRED" } });
      return { status: "expired" };
    }

    return { status: latest.status.toLowerCase() };
  }

  // Parent approves via link
  static async approveConsent(token: string, approverIp?: string): Promise<void> {
    let payload: { userId: string; parentEmail: string };
    try {
      payload = jwt.verify(token, CONSENT_JWT_SECRET) as any;
    } catch {
      throw new AppError("Approval link is invalid or has expired.", 400);
    }

    const request = await prisma.consentRequest.findFirst({
      where: { token, status: "PENDING" },
    });
    if (!request) throw new AppError("Approval link already used or not found.", 400);

    await prisma.$transaction([
      prisma.consentRequest.update({
        where: { id: request.id },
        data:  { status: "APPROVED", approvedAt: new Date(), approvedIp: approverIp },
      }),
      prisma.user.update({
        where: { id: payload.userId },
        data: {
          accountStatus:      "ACTIVE_MINOR",
          coppaConsentGranted: true,
          coppaConsentAt:      new Date(),
        },
      }),
    ]);

    logger.info({ userId: payload.userId }, "COPPA consent approved");
  }
}
