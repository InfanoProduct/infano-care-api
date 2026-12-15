import { Router } from "express";
import { AuthController } from "./auth.controller.js";
import { authenticate } from "../../common/middleware/auth.js";
import rateLimit from "express-rate-limit";

const router = Router();

const isProd = process.env.NODE_ENV === "production";

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 15 : 100,
  message: { error: "Too many OTP requests. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});

const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 10 : 50,
  message: { error: "Too many verification attempts. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * @openapi
 * tags:
 *   name: Auth
 *   description: Authentication and OTP management
 */

/**
 * @openapi
 * /api/auth/otp/send:
 *   post:
 *     summary: Request an OTP
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - phone
 *             properties:
 *               phone:
 *                 type: string
 *                 example: "+919876543210"
 *     responses:
 *       200:
 *         description: OTP sent successfully.
 *       400:
 *         description: Invalid phone number.
 */
router.post("/otp/send",          otpLimiter,       AuthController.sendOtp);
router.post("/otp/verify",        otpVerifyLimiter, AuthController.verifyOtp);
router.post("/otp/send-email",    otpLimiter,       AuthController.sendEmailOtp);
router.post("/otp/verify-email",  otpVerifyLimiter, AuthController.verifyEmailOtp);
router.post("/login",             AuthController.login);
router.post("/admin/login", rateLimit({windowMs:15*60000,limit:20,skipSuccessfulRequests:true}), AuthController.adminLogin);
router.post("/refresh",           AuthController.refresh);

router.post("/check-user",             AuthController.checkUser);
router.post("/logout",                 AuthController.logout);

router.post("/coordinator/reset-password", authenticate, AuthController.resetCoordinatorPassword);
router.post("/admin/reset-password", authenticate, AuthController.resetAdminPassword);
router.post("/coordinator/request-credentials", AuthController.requestNewCredentials);

export default router;
