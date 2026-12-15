import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import { Router } from "express";
import { SupportController } from "./support.controller.js";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { authenticate } from "../../common/middleware/auth.js";
import { rateLimit } from "express-rate-limit";
import { requireSupportStaff } from "./staff-access.js";

const router = Router();

// Public routes (also attaches userId if Bearer token is passed)
router.post("/tickets", rateLimit({windowMs:60000,limit:8}),
  (req,res,next)=>req.get("authorization") ? requireAuth(req,res,next) : next(),SupportController.createTicket);
router.post("/tickets/lookup", rateLimit({windowMs:60000,limit:10}),SupportController.lookupPublicTicket);

// Authenticated customer routes
router.get("/my/tickets", requireAuth, requireParentAccess, SupportController.listMyTickets);
router.get("/my/tickets/:id", requireAuth, requireParentAccess, SupportController.getMyTicket);
router.post("/my/tickets/:id/reply", requireAuth, requireParentAccess, SupportController.replyToMyTicket);

// Admin support console routes
router.get("/admin/tickets", authenticate, requireSupportStaff, SupportController.adminListTickets);
router.get("/admin/tickets/:id", authenticate, requireSupportStaff, SupportController.adminGetTicketDetail);
router.post("/admin/tickets/:id/messages", authenticate, requireSupportStaff, SupportController.adminAddMessage);
router.patch("/admin/tickets/:id", authenticate, requireSupportStaff, SupportController.adminUpdateTicket);
router.post("/admin/tickets/:id/action", authenticate, requireSupportStaff, SupportController.adminRunAction);
router.post("/admin/auto-close", authenticate, requireSupportStaff, SupportController.adminAutoClose);

export default router;
