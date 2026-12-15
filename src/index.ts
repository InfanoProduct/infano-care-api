import type { TLSSocket } from "node:tls";
import { allowedOrigin } from "./common/middleware/request-security.js";
import { startSupportAlerts } from "./jobs/support-alerts.js";
import { initPaidOrderDispatch } from "./jobs/paid-order-dispatch.js";
import app from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { prisma } from "./db/client.js";
import { missingWorkerSchema, workerErrorCode } from "./db/worker-schema.js";
import { initDeletionJobs } from "./jobs/deletion.js";
import { initParentJobs } from "./jobs/parent.cron.js";
import { Server } from "socket.io";
import { setupExpertSocket } from "./modules/expert/socket.service.js";
import { setupPeerLineSocket } from "./modules/peerline/peerline.socket.js";
import { setupEventsSocket } from "./modules/events/events.socket.js";
import { setupFriendsSocket } from "./modules/friends/friends.socket.js";

const MAX_DB_RETRIES = 10;
const BASE_RETRY_DELAY_MS = 2000; // 2 seconds, doubles each attempt, capped at 30s

function startWorkersWhenSchemaIsReady() {
  let checking = false;
  let previousWarning: string | undefined;
  let stopped = false;
  const check = async () => {
    if (checking || stopped) return;
    checking = true;
    try {
      const missing = await missingWorkerSchema(prisma);
      if (stopped) return;
      if (missing.length) {
        const warning = "Background jobs paused. Missing database schema: " + missing.join(", ") +
          ". Check the configured database with npm run db:migrate:status.";
        if (warning !== previousWarning) logger.warn(warning);
        previousWarning = warning;
        return;
      }
      clearInterval(timer);
      initDeletionJobs();
      startSupportAlerts();
      initPaidOrderDispatch();
      logger.info("Deletion, support and payment workers initialized");
    } catch (error) {
      if (stopped) return;
      const warning = "Background jobs paused. Database schema check failed (" + workerErrorCode(error) + ").";
      if (warning !== previousWarning) logger.warn(warning);
      previousWarning = warning;
    } finally {
      checking = false;
    }
  };
  const timer = setInterval(() => void check(), 30000).unref();
  void check();
  return () => { stopped = true; clearInterval(timer); };
}

async function connectWithRetry(attempt = 1): Promise<void> {
  try {
    await prisma.$connect();
    logger.info("Database connection established");
  } catch (error) {
    if (attempt >= MAX_DB_RETRIES) {
      logger.error(`Database connection failed after ${MAX_DB_RETRIES} attempts. Giving up.`);
      process.exit(1);
    }
    const delayMs = Math.min(BASE_RETRY_DELAY_MS * Math.pow(2, attempt - 1), 30_000);
    logger.warn(`Database unreachable (attempt ${attempt}/${MAX_DB_RETRIES}). Retrying in ${delayMs / 1000}s...`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return connectWithRetry(attempt + 1);
  }
}

async function bootstrap() {
  try {
    // Start HTTP server immediately
    const server = app.listen(env.PORT, "0.0.0.0", () => {
      logger.info(`Server running on http://0.0.0.0:${env.PORT} (LAN accessible)`);
      logger.info(`Swagger docs available at http://localhost:${env.PORT}/api-docs`);
    });

    // Test database connection in parallel with retry
    connectWithRetry().catch((err) => {
      logger.error({ err }, "Initial DB connection error");
    });

    // Initialize background jobs
    initParentJobs();
    const stopWorkerSchemaCheck = startWorkersWhenSchemaIsReady();

    // Initialize Socket.io for Real-time Expert Chat
    const io = new Server(server, {
      maxHttpBufferSize:64*1024,
      allowRequest:(req,callback)=>{
        const address = req.socket.remoteAddress;
        const trustProxy = app.get("trust proxy fn") as (ip:string,hop:number)=>boolean;
        const tls = Boolean((req.socket as TLSSocket).encrypted) || Boolean(address && trustProxy(address,0) &&
          req.headers["x-forwarded-proto"]==="https");
        callback(null,allowedOrigin(req.headers.origin) && (!env.ENFORCE_HTTPS || tls));
      },
      cors: {
        origin: (origin,callback)=>callback(null,allowedOrigin(origin)),
        methods: ["GET", "POST"]
      }
    });

    setupExpertSocket(io);
    setupPeerLineSocket(io);
    if (env.NODE_ENV !== "production") setupEventsSocket(io);
    setupFriendsSocket(io);
    logger.info("Socket.io initialized and attached to Expert Chat, PeerLine, Events, and Friends.");

    const shutdown = async () => {
      logger.info("Gracefully shutting down...");
      stopWorkerSchemaCheck();
      io.close(); // Close socket server
      server.close(async () => {
        await prisma.$disconnect();
        logger.info("Server and database connections closed.");
        process.exit(0);
      });
    };

    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  } catch (error) {
    logger.error({ err: error }, "Failed to start server:");
    process.exit(1);
  }
}

bootstrap();
