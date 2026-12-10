import { prisma } from "../../db/client.js";
import { BADGES, GARDEN_LEVELS, OFFERINGS, REWARD_RULES, SHOP_ITEMS } from "./data.js";

export async function seedRewardsCatalog() {
  for (const o of OFFERINGS) {
    await prisma.offering.upsert({
      where: { key: o.key },
      update: {
        name: o.name,
        shortName: o.short,
        ageBand: o.ageBand,
        isFree: o.isFree,
        requiresDelivery: o.requiresDelivery,
        colorBg: o.bg,
        colorInk: o.ink,
      },
      create: {
        key: o.key,
        name: o.name,
        shortName: o.short,
        ageBand: o.ageBand,
        isFree: o.isFree,
        requiresDelivery: o.requiresDelivery,
        colorBg: o.bg,
        colorInk: o.ink,
      },
    });
  }

  for (const lv of GARDEN_LEVELS) {
    await prisma.gardenLevel.upsert({
      where: { id: lv.id },
      update: {
        name: lv.name,
        minLifetimePetals: lv.minLifetimePetals,
        sortOrder: lv.sortOrder,
      },
      create: {
        id: lv.id,
        name: lv.name,
        minLifetimePetals: lv.minLifetimePetals,
        sortOrder: lv.sortOrder,
      },
    });
  }

  for (const r of REWARD_RULES) {
    await prisma.rewardRule.upsert({
      where: { id: r.id },
      update: {
        offeringKey: r.offering,
        eventType: r.eventType,
        label: r.label,
        petals: r.petals,
        capScope: r.capScope,
        entityKey: r.entityKey,
        maxOccurrences: r.maxOccurrences,
        cadenceLabel: r.cadenceLabel,
        status: r.status,
        active: true,
      },
      create: {
        id: r.id,
        offeringKey: r.offering,
        eventType: r.eventType,
        label: r.label,
        petals: r.petals,
        capScope: r.capScope,
        entityKey: r.entityKey,
        maxOccurrences: r.maxOccurrences,
        cadenceLabel: r.cadenceLabel,
        status: r.status,
        active: true,
      },
    });
  }

  for (const b of BADGES) {
    await prisma.rewardBadge.upsert({
      where: { id: b.id },
      update: {
        offeringKey: b.offering,
        name: b.name,
        howToEarn: b.howToEarn,
        icon: b.icon,
        colorBg: b.bg,
        colorInk: b.ink,
        bonusPetals: b.bonusPetals,
        metric: b.metric,
        goal: b.goal,
        secretUntilEarned: b.secretUntilEarned,
        showToParentDefault: b.showToParentDefault,
        sortOrder: b.sortOrder,
        status: b.status,
        active: true,
      },
      create: {
        id: b.id,
        offeringKey: b.offering,
        name: b.name,
        howToEarn: b.howToEarn,
        icon: b.icon,
        colorBg: b.bg,
        colorInk: b.ink,
        bonusPetals: b.bonusPetals,
        metric: b.metric,
        goal: b.goal,
        secretUntilEarned: b.secretUntilEarned,
        showToParentDefault: b.showToParentDefault,
        sortOrder: b.sortOrder,
        status: b.status,
        active: true,
      },
    });
  }

  for (const s of SHOP_ITEMS) {
    await prisma.shopItem.upsert({
      where: { id: s.id },
      update: {
        category: s.category,
        name: s.name,
        pricePetals: s.pricePetals,
        requiresBadgeId: s.requiresBadgeId,
        freeOnSignup: s.freeOnSignup,
        icon: s.icon,
        sortOrder: s.sortOrder,
        status: s.status,
        active: true,
      },
      create: {
        id: s.id,
        category: s.category,
        name: s.name,
        pricePetals: s.pricePetals,
        requiresBadgeId: s.requiresBadgeId,
        freeOnSignup: s.freeOnSignup,
        icon: s.icon,
        sortOrder: s.sortOrder,
        status: s.status,
        active: true,
      },
    });
  }
}

// Allow direct CLI execution via tsx
if (process.argv[1]?.includes("seed")) {
  seedRewardsCatalog()
    .then(() => {
      console.log("[RewardsSeed] Seeded offerings, garden levels, rules, badges, and shop items.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[RewardsSeed] Error:", err);
      process.exit(1);
    });
}
