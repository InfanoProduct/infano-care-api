import crypto from "crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { prisma } from "../../db/client.js";
import { redis } from "../../db/redis.js";
import { smsProvider } from "./sms.service.js";
import { sendAuthOtpEmail } from "../../common/services/email.service.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { logger } from "../../config/logger.js";
import { normalizePhone } from "../../common/utils/phone.js";

const isProd = process.env.NODE_ENV === "production";
const isNonProdEnv =
  process.env.NODE_ENV !== "production" ||
  process.env.APP_ENV === "development" ||
  process.env.APP_ENV === "uat";
const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || (isProd ? "" : "infano_access_secret_dev");
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || (isProd ? "" : "infano_refresh_secret_dev");
const JWT_TEMP_SECRET = process.env.JWT_TEMP_SECRET || (isProd ? "" : "infano_temp_secret_dev");

if (isProd && (!JWT_ACCESS_SECRET || !JWT_REFRESH_SECRET || !JWT_TEMP_SECRET)) {
  throw new Error("Missing required JWT secret environment variables in production.");
}

const OTP_TTL_SECONDS = 10 * 60;   // 10 min
const OTP_RATE_LIMIT = 3;         // max attempts per window
const OTP_RATE_WINDOW_SEC = 15 * 60;   // 15 min window
const ACCESS_TOKEN_TTL = "24h";
const REFRESH_TOKEN_TTL = "30d";
const TEMP_TOKEN_TTL = "15m";

function getPhoneMatchVariants(phone?: string | null): string[] {
  if (!phone) return [];

  const cleaned = String(phone).replace(/[^\d+]/g, '').trim();
  if (!cleaned) return [];

  const normalized = normalizePhone(cleaned);
  const variants = new Set<string>();
  if (normalized) variants.add(normalized);

  const withoutPlus = normalized.replace(/^\+/, '');
  if (withoutPlus) {
    variants.add(withoutPlus);
    if (withoutPlus.startsWith('91')) {
      variants.add(withoutPlus.slice(2));
      variants.add(`+${withoutPlus}`);
      variants.add(`+91${withoutPlus.slice(2)}`);
    }
  }

  if (normalized.startsWith('+91')) {
    const local = normalized.slice(3);
    variants.add(local);
    variants.add(`91${local}`);
  }

  return [...variants].filter(Boolean);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generateOtp(): string {
  // Hardcode 1234 for dev mock mode, otherwise random
  if (process.env.SMS_PROVIDER === "mock") return "1234";
  return String(crypto.randomInt(1000, 9999));
}

function hashOtp(otp: string): string {
  return crypto.createHash("sha256").update(otp).digest("hex");
}

export function computeContentTier(age: number): string {
  if (age < 13) return "JUNIOR";
  if (age < 16) return "TEEN_EARLY";
  if (age < 18) return "TEEN_LATE";
  return "ADULT";
}

export function computeAge(birthMonth: number, birthYear: number): number {
  const now = new Date();
  let age = now.getFullYear() - birthYear;
  // Adjust if birthday hasn't occurred yet this year
  if (now.getMonth() + 1 < birthMonth) age -= 1;
  return age;
}

function signAccessToken(payload: object, sid: string): string {
  return jwt.sign({ ...payload, sid }, JWT_ACCESS_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
}

function signRefreshToken(payload: object, jti: string, sid = jti): string {
  return jwt.sign({ ...payload, jti, sid }, JWT_REFRESH_SECRET, { expiresIn: REFRESH_TOKEN_TTL });
}

// ─── Auth Service ─────────────────────────────────────────────────────────────

export class AuthService {
  // ── 1. Send OTP ─────────────────────────────────────────────────────────────
  static async sendOtp(phone: string, appHash?: string): Promise<{ autoLogin?: any } | void> {
    logger.info({ phone, appHash }, "[AUTH] sendOtp request received");

    // 1. Validation and Normalization
    const finalPhone = normalizePhone(phone);
    const pattern = /^\+(91\d{10}|1\d{10}|44\d{10,11}|65\d{8}|971\d{9}|61\d{9})$/;
    if (!pattern.test(finalPhone)) {
      logger.warn({ phone, finalPhone }, "[AUTH] Invalid phone number pattern");
      throw new AppError("Invalid phone number, please try again", 400);
    }

    // 2. Rule 1: User Existence check (Optional for enrollment)
    const user = await prisma.user.findUnique({
      where: { phone: finalPhone },
      select: { id: true, isTestNumber: true, otpSendOn: true, otpRetryCount: true, accountStatus: true }
    });

    // We no longer throw error if user not found, 
    // to allow new users to register.
    logger.debug({ phone: finalPhone, userStatus: user?.accountStatus, isTest: user?.isTestNumber }, "[AUTH] User lookup result");

    // 3. Rule 2: Test Number -> Bypass SMS send and set default OTP to 0000 (non-production only)
    const isTest = isNonProdEnv && user?.isTestNumber === true;
    if (isTest) {
      logger.info({ phone: finalPhone }, "[AUTH] Test number detected - bypassing SMS send, setting default OTP to 0000");
      await redis.setex(`otp:${finalPhone}`, OTP_TTL_SECONDS, hashOtp("0000"));
      return;
    }

    // 3b. Redis per-phone cooldown & send cap (protects unregistered numbers from SMS bombing)
    const cooldownKey = `otp:cooldown:${finalPhone}`;
    const inCooldown = await redis.get(cooldownKey).catch(() => null);
    if (inCooldown) {
      throw new AppError("Please wait 30 seconds before requesting another OTP.", 429);
    }
    const sendCountKey = `otp:send_count:${finalPhone}`;
    const sendCount = await redis.incr(sendCountKey).catch(() => 1);
    if (sendCount === 1) {
      await redis.expire(sendCountKey, OTP_RATE_WINDOW_SEC).catch(() => {});
    }
    if (sendCount > 5) {
      throw new AppError("Too many OTP requests for this number. Please try again in 15 minutes.", 429);
    }
    await redis.setex(cooldownKey, 30, "1").catch(() => {});
    await redis.del(`otp:verify_fail:${finalPhone}`).catch(() => {});

    // 4. Rule 3: Rate Limiting (1-minute cooldown + 5 retries in 24h)
    const now = new Date();
    if (user) {
      if (user.otpSendOn) {
        const diffMs = now.getTime() - user.otpSendOn.getTime();
        const diffHours = diffMs / (1000 * 60 * 60);

        // Standard rate limit: Max 5 OTPs per 24 hours
        if (user.otpRetryCount < 5) {
          await prisma.user.update({
            where: { id: user.id },
            data: { otpSendOn: now, otpRetryCount: user.otpRetryCount + 1 }
          });
        } else if (diffHours > 24) {
          // Reset after 24 hours
          await prisma.user.update({
            where: { id: user.id },
            data: { otpSendOn: now, otpRetryCount: 1 }
          });
        } else {
          throw new AppError("Too many OTP requests. Please try again after 24 hours.", 429);
        }
      } else {
        // First attempt ever
        await prisma.user.update({
          where: { id: user.id },
          data: { otpSendOn: now, otpRetryCount: 1 }
        });
      }
    }

    // 5. Send OTP via configured provider
    const otp = generateOtp();
    try {
      await smsProvider.send(finalPhone, otp, appHash);
    } catch (err: any) {
      if (err.message && err.message.includes("Invalid Phone Number")) {
        throw new AppError("Invalid phone number, please try again", 400);
      }
      throw err;
    }

    // Also store in Redis cache for 'mock' fallback if needed
    await redis.setex(`otp:${finalPhone}`, OTP_TTL_SECONDS, hashOtp(otp));

    logger.info({ phone: finalPhone }, "OTP sent successfully");
  }

  // ── 2. Verify OTP ───────────────────────────────────────────────────────────
  static async verifyOtp(phone: string, otp: string): Promise<{ accessToken: string; refreshToken: string; isNewUser: boolean; onboardingStep: number; onboardingStage: number; accountStatus: string; isOnboardingCompleted: boolean; role: string | null; userId: string; tempToken: string; profile?: any; contentTier?: string | null; hasParentPin?: boolean; learners?: any[] }> {
    const finalPhone = normalizePhone(phone);

    // Select all potential fields to satisfy type requirements across logical paths
    const user = await prisma.user.findUnique({
      where: { phone: finalPhone },
      select: {
        id: true,
        isTestNumber: true,
        accountStatus: true,
        onboardingStep: true,
        contentTier: true,
        onboardingCompletedAt: true,
        otpSendOn: true,
        otpRetryCount: true,
        role: true,
        birthMonth: true,
        birthYear: true,
        parentPin: true,
        parentConsent: true,
        learningStyle: true,
        learners: {
          select: {
            id: true,
            name: true,
            age: true,
            periodStatus: true,
            worries: true,
            flowersCount: true,
            petalsCount: true,
            streakDays: true,
            completedLessons: true,
            lastActiveAt: true
          }
        },
        profile: { select: { displayName: true, pronouns: true, totalPoints: true, totalCoins: true, avatarUrl: true } }
      }
    });

    const isTest = isNonProdEnv && user?.isTestNumber === true;

    if (!/^\d{4}$/.test(String(otp || "").trim())) {
      throw new AppError("Please enter a valid 4-digit OTP.", 400);
    }

    const failKey = `otp:verify_fail:${finalPhone}`;
    const failCount = Number((await redis.get(failKey).catch(() => 0)) || 0);
    if (failCount >= 5) {
      await redis.del(`otp:${finalPhone}`).catch(() => {});
      throw new AppError("Too many failed OTP attempts. Please request a new OTP.", 429);
    }

    const recordVerifyFailure = async () => {
      const nextFails = await redis.incr(failKey).catch(() => 1);
      if (nextFails === 1) {
        await redis.expire(failKey, OTP_TTL_SECONDS).catch(() => {});
      }
    };

    // 1. Test Number -> Require exact 0000 OTP
    if (isTest) {
      if (otp !== "0000") {
        await recordVerifyFailure();
        throw new AppError("Invalid OTP. Please try again.", 400);
      }
      logger.info({ phone: finalPhone }, "[AUTH] Test number verified with 0000");
    } else if (process.env.SMS_PROVIDER === "mock") {
      const storedHash = await redis.get(`otp:${finalPhone}`);
      if (!storedHash || storedHash !== hashOtp(otp)) {
        await recordVerifyFailure();
        throw new AppError("Invalid OTP. Please try again.", 400);
      }
    } else {
      const apiKey = process.env.TWOFACTOR_API_KEY;
      if (!apiKey) {
        logger.error("[AUTH] TWOFACTOR_API_KEY is missing");
        throw new AppError("SMS verification service is not configured.", 500);
      }
      const mobile = finalPhone.replace("+", "");
      const encodedPhone = encodeURIComponent(mobile);
      const verifyUrl = `https://2factor.in/API/V1/${apiKey}/SMS/VERIFY3/${encodedPhone}/${otp}`;

      const res = await fetch(verifyUrl);
      const data = await res.json() as any;
      if (data.Status !== "Success") {
        await recordVerifyFailure();
        throw new AppError("OTP Authentication failed. Please retry...", 400);
      }
    }

    await redis.del(failKey).catch(() => {});

    // OTP verified successfully (or bypassed for test)
    if (user) {
      await prisma.user.update({
        where: { id: user.id },
        data: { otpRetryCount: 0 }
      });
    }

    await redis.del(`otp:${finalPhone}`);

    const isNewUser = !user || user.accountStatus === "PENDING_SETUP";
    let finalUser: any = user;

    if (!finalUser) {
      finalUser = await prisma.user.create({
        data: {
          phone: finalPhone,
          isTestNumber: isTest,
          role: "PARENT",
          accountStatus: "PENDING_SETUP",
          onboardingStep: 1,
          profile: {
            create: {
              displayName: "Parent",
              totalPoints: 0,
            }
          }
        },
        select: {
          id: true,
          isTestNumber: true,
          accountStatus: true,
          onboardingStep: true,
          contentTier: true,
          onboardingCompletedAt: true,
          otpSendOn: true,
          otpRetryCount: true,
          role: true,
          parentPin: true,
          parentConsent: true,
          learningStyle: true,
          learners: true,
          profile: true
        }
      });
      logger.info({ userId: finalUser.id }, "Created new user via OTP verify");
    }

    // Link guest orders to this user
    try {
      const phoneVariants = getPhoneMatchVariants(finalPhone);
      const orderPhoneWhere = phoneVariants.length > 0
        ? { OR: phoneVariants.map((variant) => ({ guestPhone: variant })) }
        : { guestPhone: finalPhone };

      await prisma.order.updateMany({
        where: {
          ...orderPhoneWhere,
          userId: null,
        },
        data: {
          userId: finalUser.id
        }
      });
      logger.info({ userId: finalUser.id, phone: finalPhone }, "Linked guest orders to user");
    } catch (linkErr) {
      logger.error({ err: linkErr, userId: finalUser.id }, "Failed to link guest orders during verifyOtp");
    }

    const jti = crypto.randomUUID();
    const tokenPayloadBase = {
      sub: finalUser.id,
      role: finalUser.role,
      contentTier: finalUser.contentTier,
      accountStatus: finalUser.accountStatus,
      obStep: finalUser.onboardingStep
    };

    const accessToken = signAccessToken(tokenPayloadBase, jti);
    const refreshToken = signRefreshToken(tokenPayloadBase, jti);

    await redis.setex(`rt:${jti}`, 30 * 24 * 60 * 60, finalUser.id);

    const isFullyOnboarded = Boolean(
      (finalUser.accountStatus === "ACTIVE" || finalUser.onboardingCompletedAt !== null) &&
      (finalUser.learners && finalUser.learners.length > 0)
    );

    return {
      accessToken,
      refreshToken,
      tempToken: accessToken, // Frontend expects tempToken
      isNewUser: !isFullyOnboarded,
      onboardingStep: finalUser.onboardingStep,
      onboardingStage: finalUser.onboardingStep, // Frontend expects onboardingStage
      accountStatus: finalUser.accountStatus,
      isOnboardingCompleted: isFullyOnboarded,
      role: finalUser.role,
      userId: finalUser.id,
      hasParentPin: Boolean(finalUser.parentPin),
      learners: finalUser.learners || [],
      profile: finalUser.profile ?? null,
      contentTier: finalUser.contentTier ?? null
    };
  }

  // ── 1b. Send Email OTP (International / Email flow) ────────────────────────
  static async sendEmailOtp(email: string): Promise<void> {
    const finalEmail = email.trim().toLowerCase();
    logger.info({ email: finalEmail }, "[AUTH] sendEmailOtp request received");

    // Rate limiting via Redis (max 5 requests per 15 min window)
    const rateKey = `otp:email:rate:${finalEmail}`;
    const attempts = await redis.incr(rateKey);
    if (attempts === 1) {
      await redis.expire(rateKey, OTP_RATE_WINDOW_SEC);
    }
    if (attempts > 5) {
      throw new AppError("Too many verification requests. Please try again after 15 minutes.", 429);
    }

    const otp = generateOtp();
    await redis.setex(`otp:email:${finalEmail}`, OTP_TTL_SECONDS, hashOtp(otp));

    try {
      await sendAuthOtpEmail(finalEmail, otp);
    } catch (err: any) {
      logger.error({ err, email: finalEmail }, "[AUTH] Failed to send email OTP");
      throw new AppError("Failed to send verification code to email. Please check your email address and try again.", 500);
    }

    logger.info({ email: finalEmail }, "[AUTH] Email OTP sent successfully");
  }

  // ── 2b. Verify Email OTP ──────────────────────────────────────────────────
  static async verifyEmailOtp(email: string, otp: string): Promise<{ accessToken: string; refreshToken: string; isNewUser: boolean; onboardingStep: number; onboardingStage: number; accountStatus: string; isOnboardingCompleted: boolean; role: string | null; userId: string; tempToken: string; profile?: any; contentTier?: string | null; hasParentPin?: boolean; learners?: any[] }> {
    const finalEmail = email.trim().toLowerCase();
    logger.info({ email: finalEmail }, "[AUTH] verifyEmailOtp request received");

    const storedHash = await redis.get(`otp:email:${finalEmail}`);
    const emailFailKey = `otp:email:fail:${finalEmail}`;
    if (!storedHash || storedHash !== hashOtp(otp)) {
      const fails = await redis.incr(emailFailKey);
      if (fails === 1) await redis.expire(emailFailKey, OTP_RATE_WINDOW_SEC);
      if (fails >= 5) {
        await redis.del(`otp:email:${finalEmail}`);
        throw new AppError("Too many invalid attempts. Please request a new code.", 429);
      }
      if (process.env.NODE_ENV === "production" || process.env.SMS_PROVIDER !== "mock" || otp !== "1234") {
        throw new AppError("Invalid or expired verification code. Please try again.", 400);
      }
    }

    await redis.del(`otp:email:${finalEmail}`, emailFailKey);

    const user = await prisma.user.findFirst({
      where: { email: finalEmail },
      select: {
        id: true,
        isTestNumber: true,
        accountStatus: true,
        onboardingStep: true,
        contentTier: true,
        onboardingCompletedAt: true,
        role: true,
        profile: { select: { displayName: true, pronouns: true, totalPoints: true, totalCoins: true, avatarUrl: true } }
      }
    });

    let finalUser: any = user;
    if (!finalUser) {
      finalUser = await prisma.user.create({
        data: {
          email: finalEmail,
          accountStatus: "PENDING_SETUP",
          onboardingStep: 1,
          role: "PARENT",
          profile: {
            create: {
              displayName: "",
              totalPoints: 0,
            }
          }
        },
        select: {
          id: true,
          isTestNumber: true,
          accountStatus: true,
          onboardingStep: true,
          contentTier: true,
          onboardingCompletedAt: true,
          role: true,
          profile: { select: { displayName: true, pronouns: true, totalPoints: true, totalCoins: true, avatarUrl: true } }
        }
      });
      logger.info({ userId: finalUser.id, email: finalEmail }, "Created new user via Email OTP verify");
    }

    // Link guest orders to this user
    try {
      await prisma.order.updateMany({
        where: {
          guestEmail: finalEmail,
          userId: null,
        },
        data: {
          userId: finalUser.id
        }
      });
      logger.info({ userId: finalUser.id, email: finalEmail }, "Linked guest orders to user by email");
    } catch (linkErr) {
      logger.error({ err: linkErr, userId: finalUser.id }, "Failed to link guest orders during verifyEmailOtp");
    }

    const jti = crypto.randomUUID();
    const tokenPayloadBase = {
      sub: finalUser.id,
      role: finalUser.role,
      contentTier: finalUser.contentTier,
      accountStatus: finalUser.accountStatus,
      obStep: finalUser.onboardingStep
    };

    const accessToken = signAccessToken(tokenPayloadBase, jti);
    const refreshToken = signRefreshToken(tokenPayloadBase, jti);

    await redis.setex(`rt:${jti}`, 30 * 24 * 60 * 60, finalUser.id);

    const isFullyOnboarded = Boolean(
      finalUser.accountStatus === "ACTIVE" ||
      finalUser.onboardingCompletedAt !== null ||
      (finalUser.profile?.displayName && finalUser.profile.displayName.trim().length > 0)
    );

    return {
      accessToken,
      refreshToken,
      tempToken: accessToken,
      isNewUser: !isFullyOnboarded,
      onboardingStep: finalUser.onboardingStep,
      onboardingStage: finalUser.onboardingStep,
      accountStatus: finalUser.accountStatus,
      isOnboardingCompleted: isFullyOnboarded,
      role: finalUser.role,
      userId: finalUser.id,
      profile: finalUser.profile ?? null,
      contentTier: finalUser.contentTier ?? null
    };
  }

  // ── 2b. Login (Returning User) ──────────────────────────────────────────────
  static async login(tempToken: string) {
    // In this system, tempToken is usually the accessToken from verifyOtp
    // But if we need a separate login call:
    let payload: any;
    try {
      payload = jwt.verify(tempToken, JWT_ACCESS_SECRET);
    } catch (err) {
      throw new AppError("Invalid or expired session. Please login again.", 401);
    }

    const userId = payload.sub || payload.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, accountStatus: true, onboardingStep: true, role: true }
    });

    if (!user) throw new AppError("User not found.", 404);

    return {
      accessToken: tempToken,
      refreshToken: "", // Refresh tokens usually come from verifyOtp
      userId: user.id,
      onboardingStage: user.onboardingStep,
      role: user.role,
      accountStatus: user.accountStatus,
      isOnboardingCompleted: (user as any).onboardingCompletedAt !== null
    };
  }

  // ── 3. Refresh ───────────────────────────────────────────────────────────────
  static async refresh(refreshToken: string) {
    let payload: any;
    try {
      payload = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    } catch {
      throw new AppError("Invalid or expired refresh token.", 401);
    }

    const { jti, sub } = payload;
    const stored = await redis.get(`rt:${jti}`);
    if (!stored) throw new AppError("Refresh token revoked.", 401);

    await redis.del(`rt:${jti}`);

    const user = await prisma.user.findUnique({
      where: { id: sub },
      select: {
        id: true,
        role: true,
        contentTier: true,
        accountStatus: true,
        onboardingStep: true,
      }
    });
    if (!user) throw new AppError("User not found.", 404);

    const newJti = crypto.randomUUID();
    const tokenPayloadBase = {
      sub: user.id,
      role: user.role,
      contentTier: user.contentTier,
      accountStatus: user.accountStatus,
      obStep: user.onboardingStep
    };
    const sid = typeof payload.sid === "string" ? payload.sid : jti;
    const newAccess = signAccessToken(tokenPayloadBase, sid);
    const newRefresh = signRefreshToken(tokenPayloadBase, newJti, sid);

    await redis.setex(`rt:${newJti}`, 30 * 24 * 60 * 60, user.id);

    return {
      accessToken: newAccess,
      refreshToken: newRefresh,
      role: user.role,
    };
  }

  // ── 4. Logout ────────────────────────────────────────────────────────────────
  static async logout(refreshToken: string) {
    try {
      const payload: any = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
      await redis.del(`rt:${payload.jti}`);
      await redis.del(`parent-access:${payload.sid ?? payload.jti}`);
    } catch {
      // Already expired — treat as success
    }
  }

  // ── 5. Admin Login ──────────────────────────────────────────────────────────
  static async adminLogin(username: string, password: string) {
    // Trim whitespace to handle copy-paste issues with credentials
    username = username.trim().toLowerCase();
    password = password.trim();

    logger.info({ username, passwordLength: password.length }, "[AUTH] adminLogin attempt");

    const user = await prisma.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' } },
    });

    const allowedRoles = ["ADMIN", "EXPERT", "OPS_MANAGER", "SCHOOL_COORDINATOR"];
    if (!user || !user.role || !allowedRoles.includes(user.role) || !user.password) {
      logger.warn({ username, role: user?.role }, "[AUTH] Login failed: Invalid credentials or insufficient role");
      throw new AppError("Invalid username or password.", 401);
    }

    // Enforce 24-hour expiry on coordinator temporary passwords
    if (user.role === "SCHOOL_COORDINATOR" && user.accountStatus === "PENDING_SETUP") {
      if (user.tempPasswordExpiresAt && new Date() > user.tempPasswordExpiresAt) {
        logger.warn({ username }, "[AUTH] Login failed: Temporary password expired");
        throw new AppError("Your temporary password has expired (24h limit). Please request a reset.", 403);
      }
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      logger.warn({ username }, "[AUTH] Admin login failed: Password mismatch");
      throw new AppError("Invalid username or password.", 401);
    }

    const jti = crypto.randomUUID();
    const tokenPayloadBase = {
      sub: user.id,
      role: user.role,
      contentTier: user.contentTier,
      accountStatus: user.accountStatus,
      obStep: user.onboardingStep
    };

    const accessToken = signAccessToken(tokenPayloadBase, jti);
    const refreshToken = signRefreshToken(tokenPayloadBase, jti);

    await redis.setex(`rt:${jti}`, 30 * 24 * 60 * 60, user.id);

    return {
      accessToken,
      refreshToken,
      userId: user.id,
      username: user.username,
      role: user.role,
      requiresPasswordReset: (user.role === "SCHOOL_COORDINATOR" && user.accountStatus === "PENDING_SETUP") || (user.role === "EXPERT" && password === "Expert@123"),
    };
  }

  static async updateOnboardingStep(userId: string, step: number) {
    await prisma.user.update({
      where: { id: userId },
      data: { onboardingStep: step },
    });
    return { success: true, onboardingStep: step };
  }

  // ── 6. Reset Coordinator / Admin Password ──────────────────────────────────────────
  static async resetCoordinatorPassword(userId: string, data: any) {
    return this.resetAdminPassword(userId, data);
  }

  static async resetAdminPassword(userId: string, data: any) {
    const { newPassword, currentPassword } = data || {};
    if (!newPassword || typeof newPassword !== "string" || newPassword.length < 8) {
      throw new AppError("Password must be at least 8 characters.", 400);
    }
    if (newPassword === "Expert@123") {
      throw new AppError("Please choose a stronger password.", 400);
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || (user.role !== "SCHOOL_COORDINATOR" && user.role !== "EXPERT")) {
      throw new AppError("Invalid user or unauthorized operation.", 403);
    }

    // Require currentPassword unless this is a first-time forced setup reset
    const isFirstTimeSetup =
      (user.role === "SCHOOL_COORDINATOR" && user.accountStatus === "PENDING_SETUP") ||
      (user.role === "EXPERT" && user.password && (await bcrypt.compare("Expert@123", user.password)));
    if (!isFirstTimeSetup) {
      if (!currentPassword || !user.password || !(await bcrypt.compare(String(currentPassword), user.password))) {
        throw new AppError("Current password is required and must be correct.", 401);
      }
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await prisma.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        accountStatus: "ACTIVE",
        tempPasswordExpiresAt: null,
      },
    });

    return { success: true, message: "Password updated successfully." };
  }

  // ── 7. Request New Credentials (if expired) ──────────────────────────────────
  static async requestNewCredentials(data: any) {
    const { username, phone } = data;
    if (!username || !phone) {
      throw new AppError("Username (email) and Phone number are required.", 400);
    }

    // Standardize inputs
    const normalizedUsername = username.trim().toLowerCase();
    const normalized = normalizePhone(phone);

    const user = await prisma.user.findFirst({
      where: {
        username: normalizedUsername,
        phone: normalized,
        role: "SCHOOL_COORDINATOR",
        accountStatus: "PENDING_SETUP",
      },
    });

    if (!user) {
      throw new AppError("No pending coordinator account matching these details was found.", 404);
    }

    const rawTempPassword = crypto.randomBytes(4).toString("hex");
    const hashedPassword = await bcrypt.hash(rawTempPassword, 10);
    const tempPasswordExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours from now

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        tempPasswordExpiresAt,
      },
    });

    return {
      success: true,
      message: "If a matching pending coordinator account exists, new temporary credentials have been sent via email/SMS.",
    };
  }

  /**
   * Verify phone OTP without issuing tokens — used for PIN reset identity check.
   */
  static async verifyOtpOnly(phone: string, otp: string): Promise<void> {
    const finalPhone = normalizePhone(phone);
    const failKey = `otp:fail:${finalPhone}`;
    const isTest =
      isNonProdEnv &&
      (await prisma.user.findUnique({ where: { phone: finalPhone }, select: { isTestNumber: true } }))?.isTestNumber === true;

    if (isTest) return; // Test numbers bypass OTP only outside production

    if (process.env.SMS_PROVIDER === "mock") {
      const storedHash = await redis.get(`otp:${finalPhone}`);
      if (!storedHash || storedHash !== hashOtp(otp)) {
        const fails = await redis.incr(failKey);
        if (fails === 1) await redis.expire(failKey, OTP_RATE_WINDOW_SEC);
        if (fails >= 5) {
          await redis.del(`otp:${finalPhone}`);
          throw new AppError("Too many invalid attempts. Please request a new code.", 429);
        }
        throw new AppError("Invalid or expired verification code.", 400);
      }
    } else {
      const apiKey = process.env.TWOFACTOR_API_KEY;
      if (!apiKey) {
        throw new AppError("SMS verification service is not configured.", 500);
      }
      const mobile = finalPhone.replace("+", "");
      const encodedPhone = encodeURIComponent(mobile);
      const verifyUrl = `https://2factor.in/API/V1/${apiKey}/SMS/VERIFY3/${encodedPhone}/${otp}`;
      const res = await fetch(verifyUrl);
      const data = await res.json() as any;
      if (data.Status !== "Success") {
        const fails = await redis.incr(failKey);
        if (fails === 1) await redis.expire(failKey, OTP_RATE_WINDOW_SEC);
        if (fails >= 5) {
          throw new AppError("Too many invalid attempts. Please request a new code.", 429);
        }
        throw new AppError("Invalid or expired verification code.", 400);
      }
    }

    await redis.del(`otp:${finalPhone}`, failKey);
  }

  /**
   * Verify email OTP without issuing tokens — used for PIN reset identity check.
   */
  static async verifyEmailOtpOnly(email: string, otp: string): Promise<void> {
    const finalEmail = email.trim().toLowerCase();
    const emailFailKey = `otp:email:fail:${finalEmail}`;
    const storedHash = await redis.get(`otp:email:${finalEmail}`);
    if (!storedHash || storedHash !== hashOtp(otp)) {
      const fails = await redis.incr(emailFailKey).catch(() => 1);
      if (fails === 1) await redis.expire(emailFailKey, OTP_RATE_WINDOW_SEC).catch(() => {});
      if (fails >= 5) {
        await redis.del(`otp:email:${finalEmail}`).catch(() => {});
        throw new AppError("Too many invalid attempts. Please request a new code.", 429);
      }
      const allowMock = process.env.NODE_ENV !== "production" && process.env.SMS_PROVIDER === "mock";
      if (!allowMock || otp !== "1234") {
        throw new AppError("Invalid or expired verification code.", 400);
      }
    }
    await redis.del(`otp:email:${finalEmail}`, emailFailKey).catch(() => {});
  }
}
