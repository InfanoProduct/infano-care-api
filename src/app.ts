import { prisma } from "./db/client.js";
import { missingWorkerSchema } from "./db/worker-schema.js";
import { redis } from "./db/redis.js";
import communicationPreferences from "./modules/support/communication-preferences.js";
import familyRoutes from "./modules/family/family.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { env, isProd } from "./config/env.js";
import { allowedOrigin, browserOriginGuard, httpTransportGuard, parseApiJson } from "./common/middleware/request-security.js";
import { publicUploads } from "./common/utils/storage.js";
import { errorHandler } from "./common/middleware/errorHandler.js";
import authRoutes from "./modules/auth/auth.routes.js";
import consentRoutes from "./modules/consent/consent.routes.js";
import onboardingRoutes from "./modules/onboarding/onboarding.routes.js";
import userRoutes from "./modules/user/user.routes.js";
import questRoutes from "./modules/quest/quest.routes.js";
import chatRoutes from "./modules/chat/chat.routes.js";
import expertRoutes from "./modules/expert/expert.routes.js";
import communityRoutes from "./modules/community/community.routes.js";
import peerlineRoutes from "./modules/peerline/peerline.routes.js";
import eventRoutes from "./modules/events/events.routes.js";
import safetyRoutes from "./modules/safety/safety.routes.js";
import friendsRoutes from "./modules/friends/friends.routes.js";
import adminRoutes from "./modules/admin/admin.routes.js";
import blogRoutes from "./modules/blog/blog.routes.js";
import shopRoutes from "./modules/shop/shop.routes.js";
import mindfulRoutes from "./modules/mindful/mindful.routes.js";
import enquiryRoutes from "./modules/enquiry/enquiry.routes.js";
import programsRoutes from "./modules/programs/programs.routes.js";
import parentRoutes from "./modules/parent/parent.routes.js";
import teenRouter from "./modules/teen/teen.routes.js";
import schoolRoutes from "./modules/school/school.routes.js";
import courseRoutes from "./modules/course/course.routes.js";
import ebooksRoutes from "./modules/ebooks/ebooks.routes.js";
import supportRoutes from "./modules/support/support.routes.js";
import rewardsRoutes from "./modules/rewards/rewards.routes.js";
import swaggerUi from "swagger-ui-express";
import { getSwaggerSpec } from "./config/swagger.js";

import { requestLogger } from "./common/middleware/requestLogger.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy",env.TRUST_PROXY_CIDRS.length ? env.TRUST_PROXY_CIDRS : false);

// Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "same-origin" },
    strictTransportSecurity: isProd ? {maxAge:31536000,includeSubDomains:false} : false,
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "upgrade-insecure-requests": null,
      },
    },
  })
);
app.use(requestLogger);
app.use(httpTransportGuard);
app.use(browserOriginGuard);
app.use(cors({origin:(origin,callback)=>callback(null,allowedOrigin(origin))}));
app.use("/api/shop/orders/pay-card", (_req,res) => {
  res.status(503).json({error:"Direct card checkout is unavailable."});
});
app.use("/api/shop/webhook", express.raw({type:"application/json",limit:"256kb",inflate:false}),
  (req,res,next) => {
    if (!Buffer.isBuffer(req.body)) { res.sendStatus(415); return; }
    (req as typeof req & {rawBody:Buffer}).rawBody = req.body;
    req.body = {};
    next();
  }
);

app.use(compression());
app.use(parseApiJson);
app.use(express.urlencoded({limit:"16kb",extended:false,parameterLimit:40,inflate:false}));



// Swagger Documentation (lazy-loaded on first request to speed up server boot)
if (!isProd) app.use(
  "/api-docs",
  swaggerUi.serve,
  (req: express.Request, res: express.Response, next: express.NextFunction) => {
    swaggerUi.setup(getSwaggerSpec())(req, res, next);
  }
);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/auth/consent", consentRoutes);
app.use("/api/consent", consentRoutes);
app.use("/parent/consent", consentRoutes);
app.use("/api/family", familyRoutes);
app.use("/api/onboarding", onboardingRoutes);
app.use("/api/user", userRoutes);
app.use(["/api/tracker", "/api/journal"], (_req,res) => {
  res.set("Cache-Control","no-store").status(410).json({error:"Private storage is paused."});
});
app.use("/api/quest", questRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/expert", expertRoutes);
app.use("/api/community", communityRoutes);
app.use("/api/peerline", peerlineRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/safety", safetyRoutes);
app.use("/api/friends", friendsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/blog", blogRoutes);
app.use("/api/shop", shopRoutes);
app.use("/api/mindful", mindfulRoutes);
app.use("/api/enquiry", enquiryRoutes);
app.use("/api/programs", programsRoutes);
app.use("/api/parent", parentRoutes);
app.use("/api/teen", teenRouter);
app.use("/api/school", schoolRoutes);

app.use("/api/course", courseRoutes);
app.use("/api/ebooks", ebooksRoutes);
app.use("/api/communications",communicationPreferences);
app.use("/api/support", supportRoutes);
app.use("/api/rewards", rewardsRoutes);
app.use("/uploads",publicUploads);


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
app.get(["/ready","/api/ready"],async (_req,res)=>{
  try {
    const [missing] = await Promise.all([missingWorkerSchema(prisma),redis.ping()]);
    if (missing.length) {
      res.set("Cache-Control","no-store").status(503).json({status:"unavailable"});
      return;
    }
    res.set("Cache-Control","no-store").json({status:"ready"});
  } catch {
    res.set("Cache-Control","no-store").status(503).json({status:"unavailable"});
  }
});

app.get(["/health", "/api/health"], (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Error handling
app.use(errorHandler);

export default app;
