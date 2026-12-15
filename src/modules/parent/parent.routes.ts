import { requireFamily } from "../family/family.js";
import { Router } from "express";
import { ParentController } from "./parent.controller.js";
import { ParentSpaceController } from "./parent-space.controller.js";
import { RewardsController } from "../rewards/rewards.controller.js";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { requireParentAccess, requireDeletionConfirmation } from "../../common/middleware/parentAccess.js";

const router = Router();

// Public routes (no auth required)
router.get("/daily-quote", ParentController.getDailyQuote);
router.get("/resources", ParentController.getResources);
router.get("/public/experts", ParentController.getExperts);
router.get("/public/experts/:id/slots", ParentController.getExpertSlots);
router.post("/public/experts/book", ParentController.bookPublicExpertSession);
router.post("/public/experts/verify-payment", ParentController.verifyPublicExpertSessionPayment);

router.use(requireAuth);

router.post("/invite", ParentController.invite);
router.get("/", ParentController.getLinks);
router.get("/notifications", ParentController.getNotifications);
router.delete("/notifications/:id", ParentController.dismissNotification);
router.delete("/notifications", ParentController.clearAllNotifications);
router.get("/dashboard-summary", requireParentAccess, requireFamily, ParentController.getDashboardSummary);
router.get("/daughter/:teenId/report", requireParentAccess, (_req,res)=>{res.sendStatus(404);});
router.post("/cancel/:id", ParentController.cancelInvite);
router.post("/accept/:id", ParentController.acceptInvite);

// Expert Session endpoints
router.get("/experts", ParentController.getExperts);
router.get("/experts/:id/slots", ParentController.getExpertSlots);
router.post("/experts/book", ParentController.bookExpertSession);
router.post("/experts/verify-payment", ParentController.verifyExpertSessionPayment);
router.get("/expert-sessions", ParentController.getExpertSessions);
router.patch("/expert-sessions/:id/cancel", ParentController.cancelExpertSession);
router.patch("/expert-sessions/:id/reschedule", ParentController.rescheduleExpertSession);

// Resource Bookmarks (auth required)
router.get("/bookmarks", ParentController.getBookmarks);
router.post("/resources/:id/bookmark", ParentController.bookmarkResource);
router.delete("/resources/:id/bookmark", ParentController.unbookmarkResource);

// Parent Space Orders, Refunds, Settings & Help (auth required)
router.get("/dashboard-access", ParentSpaceController.getDashboardAccess);
router.get("/deletions", requireParentAccess, ParentSpaceController.deletions);
router.get("/orders-summary", requireParentAccess, ParentSpaceController.getOrdersSummary);
router.post("/orders/:orderId/refund", requireParentAccess, ParentSpaceController.requestRefund);
router.post("/orders/:orderId/report", requireParentAccess, ParentSpaceController.reportOrderIssue);
router.patch("/orders/:orderId/address", requireParentAccess, ParentSpaceController.updateOrderAddress);

router.get("/settings", requireParentAccess, requireFamily, ParentSpaceController.getSettings);
router.patch("/settings", requireParentAccess, requireFamily, ParentSpaceController.updateSettings);
router.post("/settings/change-pin", requireParentAccess, ParentSpaceController.changePin);
router.patch("/learners/:learnerId", requireParentAccess, requireFamily, ParentSpaceController.updateLearner);
router.delete("/learners/:learnerId/health-answers", requireParentAccess, ParentSpaceController.clearHealthAnswers);
router.get("/learners/:learnerId/growth-report", requireParentAccess, (_req,res)=>{res.sendStatus(404);});
router.delete("/learners/:learnerId", requireParentAccess, requireDeletionConfirmation, ParentSpaceController.deleteLearner);

router.post("/support/concern", ParentSpaceController.submitConcern);

export default router;
