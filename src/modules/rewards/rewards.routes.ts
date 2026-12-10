import { Router } from "express";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import { RewardsController } from "./rewards.controller.js";

const router = Router();

// Public catalog endpoint (offerings, garden levels, rules, badges, shop items)
router.get("/catalog", RewardsController.getCatalog);

// Authenticated family / child endpoints
router.use(requireAuth);

router.get("/state", RewardsController.getState);
router.get("/parent-state", requireParentAccess, RewardsController.getState);
router.post("/events", RewardsController.recordEvent);
router.post("/shop/purchase", RewardsController.purchaseShopItem);
router.post("/badges/:badgeId/share", RewardsController.toggleBadgeShare);

router.get("/wishes", RewardsController.getWishes);
router.post("/wishes", RewardsController.createWish);
router.patch("/wishes/:offeringKey", RewardsController.updateWishStatus);

router.patch("/avatar", RewardsController.updateAvatar);
router.post("/gift-codes/redeem", requireParentAccess, RewardsController.redeemGiftCode);

router.get("/family-catalog", requireParentAccess, RewardsController.getFamilyCatalog);
router.get("/growth-report", requireParentAccess, RewardsController.getGrowthReport);

export default router;
