import express from "express";
import path from "path";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { env, isProd } from "./config/env.js";
import { logger } from "./config/logger.js";
import { errorHandler } from "./common/middleware/errorHandler.js";
import authRoutes from "./modules/auth/auth.routes.js";
import consentRoutes from "./modules/consent/consent.routes.js";
import onboardingRoutes from "./modules/onboarding/onboarding.routes.js";
import userRoutes from "./modules/user/user.routes.js";
import trackerRoutes from "./modules/tracker/tracker.routes.js";
import chatRoutes from "./modules/chat/chat.routes.js";
import expertRoutes from "./modules/expert/expert.routes.js";
import eventRoutes from "./modules/events/events.routes.js";
import safetyRoutes from "./modules/safety/safety.routes.js";
import adminRoutes from "./modules/admin/admin.routes.js";
import blogRoutes from "./modules/blog/blog.routes.js";
import shopRoutes from "./modules/shop/shop.routes.js";
import mindfulRoutes from "./modules/mindful/mindful.routes.js";
import enquiryRoutes from "./modules/enquiry/enquiry.routes.js";
import parentRoutes from "./modules/parent/parent.routes.js";
import teenRouter from "./modules/teen/teen.routes.js";
import schoolRoutes from "./modules/school/school.routes.js";
import journalRoutes from "./modules/journal/journal.routes.js";
import courseRoutes from "./modules/course/course.routes.js";
import ebooksRoutes from "./modules/ebooks/ebooks.routes.js";
import supportRoutes from "./modules/support/support.routes.js";
import rewardsRoutes from "./modules/rewards/rewards.routes.js";
import notificationsRoutes from "./modules/notifications/notifications.routes.js";
import surveyRoutes from "./modules/survey/survey.routes.js";
import swaggerUi from "swagger-ui-express";
import { getSwaggerSpec } from "./config/swagger.js";

import { requestLogger } from "./common/middleware/requestLogger.js";
import { authenticate } from "./common/middleware/auth.js";

const app = express();

// Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "upgrade-insecure-requests": null,
      },
    },
  })
);
const DEFAULT_INFANO_ORIGINS = [
  "https://infano.care",
  "https://www.infano.care",
  "https://uat.infano.care",
  "https://dev.infano.care",
];
const allowedOrigins = env.ALLOWED_ORIGINS.length > 0 ? env.ALLOWED_ORIGINS : DEFAULT_INFANO_ORIGINS;

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      if (!isProd && env.ALLOWED_ORIGINS.length === 0) {
        return callback(null, true);
      }
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS origin not allowed"));
    },
    credentials: true,
  })
);

const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 500 : 2000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === "/health" || req.path === "/api/health" || req.path.includes("/webhook"),
  message: { error: "Too many requests from this IP. Please try again later." },
});
app.use(globalApiLimiter);
// ── Raw-body capture for webhooks ────────────────────────────────────────────
// IMPORTANT: Must be registered BEFORE express.json() and use exact POST paths
// so /api/shop/webhook does not swallow /api/shop/webhook/paypal as a prefix.
app.post(
  "/api/shop/webhook/paypal",
  express.raw({ type: "application/json" }),
  (req: any, _res: any, next: any) => {
    req.rawBody = req.body as Buffer;
    req.body = {};
    next();
  }
);
app.post(
  "/api/shop/webhook",
  express.raw({ type: "application/json" }),
  (req: any, _res: any, next: any) => {
    req.rawBody = req.body as Buffer;
    try {
      req.body = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString("utf8")) : req.body;
    } catch {
      req.body = {};
    }
    next();
  }
);
app.post(
  "/api/notifications/webhooks/konnectly",
  express.raw({ type: "application/json" }),
  (req: any, _res: any, next: any) => {
    req.rawBody = req.body as Buffer;
    req.body = {};
    next();
  }
);

app.use(compression());
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ limit: "5mb", extended: true }));

// Clear, formatted HTTP request & response logger with timing and error insights
app.use(requestLogger);

// Swagger Documentation (disabled in production)
if (!isProd) {
  app.use(
    "/api-docs",
    swaggerUi.serve,
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      swaggerUi.setup(getSwaggerSpec())(req, res, next);
    }
  );
}

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/auth/consent", consentRoutes);
app.use("/api/consent", consentRoutes);
app.use("/parent/consent", consentRoutes);
app.use("/api/onboarding", onboardingRoutes);
app.use("/api/user", userRoutes);
app.use("/api/tracker", trackerRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/expert", expertRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/safety", safetyRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/blog", blogRoutes);
app.use("/api/shop", shopRoutes);
app.use("/api/mindful", mindfulRoutes);
app.use("/api/enquiry", enquiryRoutes);
app.use("/api/parent", parentRoutes);
app.use("/api/teen", teenRouter);
app.use("/api/school", schoolRoutes);
app.use("/api/journal", journalRoutes);
app.use("/api/course", courseRoutes);
app.use("/api/ebooks", ebooksRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/rewards", rewardsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/surveys", surveyRoutes);
// Require authentication for private user/paid upload directories
app.use(
  ["/uploads/chat", "/uploads/peerline", "/uploads/support", "/uploads/temp", "/uploads/ebooks", "/uploads/books"],
  authenticate
);
app.use(
  "/uploads",
  express.static(path.resolve(process.env.UPLOAD_PATH || "uploads"), {
    dotfiles: "deny",
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
    },
  })
);


/**
 * @openapi
 * /health:
 *   get:
 *     summary: Health Check
 *     description: Returns the health status of the API.
 *     responses:
 *       200:
 *         description: API is healthy.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: ok
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 */
app.get(["/health", "/api/health"], (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Error handling
app.use(errorHandler);

export default app;
