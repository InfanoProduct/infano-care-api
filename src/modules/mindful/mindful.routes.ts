import { Router } from "express";
import { MindfulController } from "./mindful.controller.js";
import { authenticate } from "../../common/middleware/auth.js";
import { requireAdmin } from "../../common/middleware/requireAdmin.js";

const router = Router();

router.get("/", authenticate, MindfulController.list);
router.post("/complete", authenticate, MindfulController.complete);
router.post("/admin/create", authenticate, requireAdmin, MindfulController.create);

export default router;
