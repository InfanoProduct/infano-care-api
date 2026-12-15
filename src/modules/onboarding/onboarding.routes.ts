import { requireFamily } from "../family/family.js";
import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import { Router } from "express";
import { OnboardingController } from "./onboarding.controller.js";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { rateLimit } from "express-rate-limit";

const router = Router();

router.use(requireAuth);

// The legacy flow collected birth dates and health details outside family consent.
router.post(["/profile","/personalization","/avatar","/journey-name","/complete"], (_req,res)=>{
  res.status(410).json({error:"Use family onboarding."});
});

// Parent & Daughter Onboarding Routes
router.get("/status",            OnboardingController.getOnboardingStatus);
router.post("/parent-consent", requireParentAccess,   OnboardingController.saveParentConsent);
router.post("/daughter-profile", requireParentAccess, OnboardingController.saveDaughterProfile);
router.post("/parent-space", requireParentAccess,     OnboardingController.saveParentSpace);
router.get("/parent-access",    OnboardingController.getParentAccess);
router.delete("/parent-access", OnboardingController.leaveParentSpace);
router.post("/verify-pin", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.userId!,
  skipSuccessfulRequests: true,
}), OnboardingController.verifyParentPin);
router.post("/reset-pin/request",  OnboardingController.requestPinReset);
router.post("/reset-pin/confirm",  OnboardingController.confirmPinReset);
router.get("/learners", requireFamily,          OnboardingController.getLearners);

export default router;
