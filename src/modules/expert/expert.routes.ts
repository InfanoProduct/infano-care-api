import { Router } from "express";
import { ExpertController } from "./expert.controller.js";
import { authenticate } from "../../common/middleware/auth.js";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";

const router = Router();

router.use(authenticate);
router.use(async (req, _res, next) => {
  try {
    const userId = (req as any).userId || (req as any).user?.id;
    if (!userId) return next(new AppError("Authentication required", 401));
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!user || (user.role !== "EXPERT" && user.role !== "ADMIN")) {
      return next(new AppError("Forbidden: Expert or Admin access required", 403));
    }
    next();
  } catch (err) {
    next(err);
  }
});

router.get("/calendar", ExpertController.getCalendarSettings);
router.put("/calendar", ExpertController.updateCalendarSettings);



router.get("/sessions", ExpertController.getSessions);
router.get("/my-sessions", ExpertController.getSessions);
router.patch("/sessions/:id/complete", ExpertController.completeSession);
router.patch("/sessions/:id/status", ExpertController.updateSessionStatus);
router.patch("/sessions/:id/meet-link", ExpertController.updateSessionMeetLink);
router.patch("/sessions/:id/reschedule", ExpertController.rescheduleSession);


export default router;
