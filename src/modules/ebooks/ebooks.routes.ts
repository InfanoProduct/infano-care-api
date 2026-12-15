import { Router } from "express";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import { EbooksController } from "./ebooks.controller.js";

const router = Router();

router.get("/library", requireAuth, EbooksController.getLibrary);
router.get("/parent-library", requireAuth, requireParentAccess, EbooksController.getLibrary);
router.get("/:bookSlug/state", requireAuth, EbooksController.getState);
router.put("/:bookSlug/state", requireAuth, EbooksController.saveState);
router.post("/:bookSlug/events", requireAuth, EbooksController.recordEvent);

export default router;
