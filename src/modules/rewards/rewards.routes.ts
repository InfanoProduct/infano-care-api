import { requireFamily, requireLearner } from "../family/family.js";
import { Router } from "express";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import { RewardsController } from "./rewards.controller.js";

const router = Router();

// Public catalog endpoint (offerings, garden levels, rules, badges, shop items)
router.get("/catalog", RewardsController.getCatalog);

// Authenticated family / child endpoints
router.use(requireAuth);

router.get("/state", requireLearner, RewardsController.getState);
router.get("/parent-state", requireParentAccess, requireFamily, RewardsController.getState);
router.post("/events", requireLearner, RewardsController.recordEvent);
router.post("/shop/purchase", requireLearner, RewardsController.purchaseShopItem);
router.post("/badges/:badgeId/share", requireLearner, RewardsController.toggleBadgeShare);

router.get("/wishes", requireLearner, RewardsController.getWishes);
router.post("/wishes", requireLearner, RewardsController.createWish);
router.patch("/wishes/:offeringKey", requireParentAccess, requireFamily, RewardsController.updateWishStatus);

router.patch("/avatar", requireLearner, RewardsController.updateAvatar);
router.post("/gift-codes/redeem", requireParentAccess, requireFamily, RewardsController.redeemGiftCode);

router.get("/family-catalog", requireParentAccess, requireFamily, RewardsController.getFamilyCatalog);
router.get("/growth-report", (_req,res)=>{res.sendStatus(404);});

export default router;
