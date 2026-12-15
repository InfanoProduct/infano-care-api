import { requireFamily, requireLearner } from "../family/family.js";
import { Router } from "express";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import { EbooksController } from "./ebooks.controller.js";

const router = Router();

router.get("/library", requireAuth, requireLearner, EbooksController.getLibrary);
router.get("/parent-library", requireAuth, requireParentAccess, requireFamily, EbooksController.getLibrary);
router.get("/:bookSlug/state", requireAuth, requireLearner, EbooksController.getState);
router.put("/:bookSlug/state", requireAuth, requireLearner, EbooksController.saveState);
router.post("/:bookSlug/events", requireAuth, requireLearner, EbooksController.recordEvent);

export default router;
