import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.js";
import { requireAdmin } from "../../common/middleware/requireAdmin.js";
import { NotificationsController } from "./notifications.controller.js";

const router = Router();

router.post("/webhooks/konnectly", NotificationsController.handleKonnectlyWebhook);
router.get("/unsubscribe", NotificationsController.unsubscribe);
router.post("/unsubscribe", NotificationsController.unsubscribe);

router.get("/admin/logs", authenticate, requireAdmin, NotificationsController.listDeliveryLogs);

export default router;
