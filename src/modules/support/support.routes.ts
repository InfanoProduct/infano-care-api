import { Router } from "express";
import { SupportController } from "./support.controller.js";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { authenticate } from "../../common/middleware/auth.js";
import { requireAdmin } from "../../common/middleware/requireAdmin.js";

const router = Router();

// Public routes (also attaches userId if Bearer token is passed)
router.post("/tickets", SupportController.createTicket);
router.get("/tickets/lookup", SupportController.lookupPublicTicket);

// Authenticated customer routes
router.get("/my/tickets", requireAuth, SupportController.listMyTickets);
router.get("/my/tickets/:id", requireAuth, SupportController.getMyTicket);
router.post("/my/tickets/:id/reply", requireAuth, SupportController.replyToMyTicket);

// Admin support console routes
router.get("/admin/tickets", authenticate, requireAdmin, SupportController.adminListTickets);
router.get("/admin/tickets/:id", authenticate, requireAdmin, SupportController.adminGetTicketDetail);
router.post("/admin/tickets/:id/messages", authenticate, requireAdmin, SupportController.adminAddMessage);
router.patch("/admin/tickets/:id", authenticate, requireAdmin, SupportController.adminUpdateTicket);
router.post("/admin/tickets/:id/action", authenticate, requireAdmin, SupportController.adminRunAction);
router.post("/admin/auto-close", authenticate, requireAdmin, SupportController.adminAutoClose);

export default router;
