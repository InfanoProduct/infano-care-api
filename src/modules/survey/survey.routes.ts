import { Router } from "express";
import rateLimit from "express-rate-limit";
import { SurveyController } from "./survey.controller.js";
import { authenticate } from "../../common/middleware/auth.js";
import { requireAdmin } from "../../common/middleware/requireAdmin.js";
import { validate } from "../../common/middleware/validate.js";
import {
  startSurveySchema,
  saveStepSchema,
  recordEventSchema,
  createSurveySchema,
  updateSurveySchema,
} from "./survey.schema.js";

const router = Router();

const publicSurveyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many survey requests. Please try again shortly." },
});

// Admin endpoints (must be registered BEFORE /:slug)
router.get("/admin", authenticate, requireAdmin, SurveyController.adminListSurveys);
router.post("/admin", authenticate, requireAdmin, validate(createSurveySchema), SurveyController.adminCreateSurvey);
router.get("/admin/:id", authenticate, requireAdmin, SurveyController.adminGetSurvey);
router.patch("/admin/:id", authenticate, requireAdmin, validate(updateSurveySchema), SurveyController.adminUpdateSurvey);
router.delete("/admin/:id", authenticate, requireAdmin, SurveyController.adminDeleteSurvey);
router.get("/admin/:id/analytics", authenticate, requireAdmin, SurveyController.adminGetAnalytics);
router.get("/admin/:id/export", authenticate, requireAdmin, SurveyController.adminExportCsv);
router.delete("/admin/responses/:responseId", authenticate, requireAdmin, SurveyController.adminDeleteResponse);

// Public survey endpoints
router.get("/:slug", publicSurveyLimiter, SurveyController.getPublicSurvey);
router.post("/:slug/start", publicSurveyLimiter, validate(startSurveySchema), SurveyController.startOrResume);
router.post("/responses/:id/step", publicSurveyLimiter, validate(saveStepSchema), SurveyController.saveStep);
router.post("/responses/:id/events", publicSurveyLimiter, validate(recordEventSchema), SurveyController.recordEvent);
router.delete("/responses/:id", publicSurveyLimiter, SurveyController.withdrawResponse);

export default router;
