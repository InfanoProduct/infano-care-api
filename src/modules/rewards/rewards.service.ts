import { prisma, type Prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import {
  BADGES,
  GARDEN_LEVELS,
  OFFERINGS,
  REWARD_RULES,
  SHOP_ITEMS,
  badgeProgress,
  gardenFlowers,
  levelFor,
  processEvent,
  purchase,
  walletSummary,
} from "./index.js";
import type {
  AgeBand,
  ChildRewardsState,
  Entitlement,
  EventType,
  LearningEvent,
  LedgerEntry,
  OfferingKey,
} from "./types.js";

function ageToAgeBand(age: string): AgeBand {
  const n = parseInt(age, 10);
  if (Number.isNaN(n)) return "10–14";
  if (n <= 8) return "6–8";
  if (n <= 10) return "8–10";
  if (n <= 14) return "10–14";
  return "15–18";
}

function visibleProgressMetrics(metrics: Record<string, number>) {
  const keys = [
    "course.lessons_completed",
    "ebook.chapters_completed",
    "ebook.activities_completed",
    "book.chapters_ticked",
    "wb.pages_stamped",
    "bubble.stories_read",
    "bubble.activities_completed",
  ];
  const result: Record<string, number> = {};
  for (const key of keys) {
    const value = metrics[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Product catalog for Pay-the-Difference & Parent Shop.
 * Mirrors the family dashboard catalog SKUs with INR pricing.
 */
export const FAMILY_SHOP_PRODUCTS = [
  {
    id: "prod-course",
    type: "offering" as const,
    offeringKey: "course" as OfferingKey,
    title: "GirlHood: HerNext",
    subtitle: "15 interactive video lessons, games & check-ins",
    ageBand: "10–14",
    mrpInr: 1499,
    priceInr: 999,
    requiresDelivery: false,
    includes: ["course"] as OfferingKey[],
  },
  {
    id: "prod-ebook",
    type: "offering" as const,
    offeringKey: "ebook" as OfferingKey,
    title: "The Awkward Age eBook",
    subtitle: "9 chapters & 36 interactive activities",
    ageBand: "10–14",
    mrpInr: 599,
    priceInr: 399,
    requiresDelivery: false,
    includes: ["ebook"] as OfferingKey[],
  },
  {
    id: "prod-book",
    type: "offering" as const,
    offeringKey: "book" as OfferingKey,
    title: "The Awkward Age (Paperback Book)",
    subtitle: "Illustrated hardcover delivered to your door",
    ageBand: "10–14",
    mrpInr: 799,
    priceInr: 599,
    requiresDelivery: true,
    includes: ["book"] as OfferingKey[],
  },
  {
    id: "prod-wb",
    type: "offering" as const,
    offeringKey: "wb" as OfferingKey,
    title: "Gigi’s Field Guide (Workbook)",
    subtitle: "5 hands-on sections & reflection pages",
    ageBand: "10–14",
    mrpInr: 699,
    priceInr: 499,
    requiresDelivery: true,
    includes: ["wb"] as OfferingKey[],
  },
  {
    id: "prod-bubble",
    type: "offering" as const,
    offeringKey: "bubble" as OfferingKey,
    title: "My Body, My Bubble eBook",
    subtitle: "6 gentle stories & 12 activities for younger learners",
    ageBand: "6–8",
    mrpInr: 499,
    priceInr: 349,
    requiresDelivery: false,
    includes: ["bubble"] as OfferingKey[],
  },
  {
    id: "bundle-complete-kit",
    type: "bundle" as const,
    offeringKey: null,
    title: "Complete Growing-Up Bundle",
    subtitle: "HerNext Course + eBook + Paperback Book + Gigi’s Field Guide",
    ageBand: "10–14",
    mrpInr: 3596,
    priceInr: 2199,
    requiresDelivery: true,
    includes: ["course", "ebook", "book", "wb"] as OfferingKey[],
  },
];

export class RewardsService {
  static async resolveChild(userId: string, childId?: string) {
    const child = childId
      ? await prisma.learnerProfile.findFirst({
          where: { id: childId, parentId: userId },
        })
      : await prisma.learnerProfile.findFirst({
          where: { parentId: userId },
          orderBy: { createdAt: "asc" },
        });

    if (!child) {
      throw new AppError("Learner profile not found.", 404);
    }
    return child;
  }

  /**
   * Syncs existing CourseEnrollment & completed Orders into ChildEntitlement
   * so existing purchases immediately unlock offerings in the new dashboard.
   */
  private static async syncLegacyEntitlements(userId: string, childId: string) {
    const [existing, enrollments, orders] = await Promise.all([
      prisma.childEntitlement.findMany({ where: { childId } }),
      prisma.courseEnrollment.findMany({
        where: { userId, status: { in: ["ACTIVE", "COMPLETED"] } },
        select: { id: true },
      }),
      prisma.order.findMany({
        where: {
          userId,
          isActive: true,
          orderStatus: { not: "CANCELLED" },
          OR: [{ paymentStatus: "COMPLETED" }, { paymentMethod: "COD" }],
        },
        include: { items: { include: { product: true } } },
      }),
    ]);

    const deliveredOrderIds = new Set(orders.filter((order) => order.orderStatus === "DELIVERED").map((order) => order.id));
    const deliveredEntitlements = existing.filter((entry) =>
      entry.status === "awaiting_delivery" && entry.sourceOrderId && deliveredOrderIds.has(entry.sourceOrderId)
    );
    if (deliveredEntitlements.length) {
      await prisma.childEntitlement.updateMany({
        where: {
          childId,
          status: "awaiting_delivery",
          OR: deliveredEntitlements.map((entry) => ({ offeringKey: entry.offeringKey, sourceOrderId: entry.sourceOrderId })),
        },
        data: { status: "active" },
      });
    }

    const have = new Set(existing.map((e) => e.offeringKey));
    const toUpsert: Array<{ offeringKey: string; status: string; sourceOrderId?: string }> = [];
    const queueOffering = (offeringKey: string, status: string, sourceOrderId?: string) => {
      if (have.has(offeringKey)) return;
      have.add(offeringKey);
      toUpsert.push({ offeringKey, status, sourceOrderId });
    };

    if (enrollments.length > 0) {
      queueOffering("course", "active");
    }

    const syncProductEntry = (
      entry: { slug?: string | null; title?: string | null; type?: string | null },
      delivered: boolean,
      orderId: string
    ) => {
      const slug = (entry.slug || "").toLowerCase();
      const name = (entry.title || "").toLowerCase();
      const type = (entry.type || "").toUpperCase();

      if (type === "COURSE" || slug.includes("hernext")) {
        queueOffering("course", "active", orderId);
      } else if (slug.includes("bubble") || name.includes("my bubble")) {
        queueOffering("bubble", "active", orderId);
      } else if (type === "EBOOK" || ((slug.includes("awkward-age") || name.includes("awkward age")) && slug.includes("ebook"))) {
        queueOffering("ebook", "active", orderId);
      } else if (type === "WORKBOOK" || slug.includes("workbook") || slug.includes("field-guide") || name.includes("field guide")) {
        queueOffering("wb", delivered ? "active" : "awaiting_delivery", orderId);
      } else if (type === "BOOK" || slug.includes("awkward-age") || name.includes("awkward age")) {
        queueOffering("book", delivered ? "active" : "awaiting_delivery", orderId);
      }
    };

    for (const order of orders) {
      const delivered = order.orderStatus === "DELIVERED";
      for (const item of order.items) {
        if (!item.product) continue;
        const bundleItems = Array.isArray(item.product.bundleItems)
          ? (item.product.bundleItems as Array<{ slug?: string; title?: string; type?: string }>)
          : [];
        if (bundleItems.length > 0) {
          for (const bundled of bundleItems) {
            syncProductEntry(bundled, delivered, order.id);
          }
        } else {
          syncProductEntry(item.product, delivered, order.id);
        }
      }
    }

    if (toUpsert.length > 0) {
      await Promise.all(
        toUpsert.map((row) =>
          prisma.childEntitlement.upsert({
            where: { childId_offeringKey: { childId, offeringKey: row.offeringKey } },
            update: { status: row.status, sourceOrderId: row.sourceOrderId },
            create: {
              childId,
              offeringKey: row.offeringKey,
              status: row.status,
              sourceOrderId: row.sourceOrderId,
            },
          })
        )
      );
    }
  }

  /**
   * Backfills legacy course lessons, eBook activities/pages, and journal entries
   * into the unified rewards engine once per child if no LearningEvents exist yet.
   */
  private static async syncLegacyProgress(userId: string, childId: string) {
    const existingCount = await prisma.learningEvent.count({ where: { childId } });
    if (existingCount > 0) return;

    const child = await prisma.learnerProfile.findUnique({
      where: { id: childId },
      include: {
        ebookStates: true,
        journalEntries: { select: { id: true, createdAt: true }, take: 20 },
      },
    });
    if (!child) return;

    const events: Array<{
      id: string;
      type: EventType;
      occurredAt: string;
      localDate: string;
      payload?: Record<string, string | number | boolean>;
    }> = [];

    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);

    const hasAnyProgress =
      child.completedLessons.length > 0 ||
      child.ebookStates.length > 0 ||
      child.journalEntries.length > 0 ||
      child.petalsCount > 0;

    if (hasAnyProgress) {
      events.push({
        id: `legacy_seed_${childId}`,
        type: "onboarding.seed_planted",
        occurredAt: child.createdAt.toISOString(),
        localDate: toIsoDate(child.createdAt),
      });
    }

    for (const lessonId of child.completedLessons) {
      events.push({
        id: `legacy_lesson_${childId}_${lessonId}`,
        type: "course.lesson_completed",
        occurredAt: nowIso,
        localDate: today,
        payload: { lessonId },
      });
    }

    for (const eb of child.ebookStates) {
      const st = (eb.state || {}) as Record<string, unknown>;
      const doneMap = (st.done || {}) as Record<string, unknown>;
      const readMap = (st.read || {}) as Record<string, unknown>;
      for (const actId of Object.keys(doneMap).slice(0, 36)) {
        if (doneMap[actId]) {
          events.push({
            id: `legacy_eb_act_${childId}_${actId}`,
            type: "ebook.activity_completed",
            occurredAt: nowIso,
            localDate: today,
            payload: { activityId: actId },
          });
        }
      }
      // Award chapter 1 if any pages read (> 0)
      if (Object.keys(readMap).length > 0) {
        events.push({
          id: `legacy_eb_ch_${childId}_1`,
          type: "ebook.chapter_completed",
          occurredAt: nowIso,
          localDate: today,
          payload: { chapter: 1 },
        });
      }
    }

    for (const j of child.journalEntries) {
      events.push({
        id: `legacy_journal_${j.id}`,
        type: "journal.entry_saved",
        occurredAt: j.createdAt.toISOString(),
        localDate: toIsoDate(j.createdAt),
      });
    }

    for (const ev of events) {
      await this.recordEvent(userId, { childId, ...ev }, { skipEntitlementSync: true }).catch(() => {});
    }
  }

  private static async loadStateTx(
    db: Prisma.TransactionClient | typeof prisma,
    child: { id: string; age: string }
  ): Promise<ChildRewardsState> {
    const childId = child.id;
    const [
      entitlementRows,
      metricRows,
      entityRows,
      awardRows,
      eventRows,
      ledgerRows,
      badgeRows,
      inventoryRows,
      activeDayRows,
    ] = await Promise.all([
      db.childEntitlement.findMany({ where: { childId } }),
      db.childMetric.findMany({ where: { childId } }),
      db.childMetricEntity.findMany({ where: { childId } }),
      db.rewardAward.findMany({ where: { childId } }),
      db.learningEvent.findMany({ where: { childId }, select: { id: true } }),
      db.learnerPetalLedger.findMany({ where: { learnerId: childId }, orderBy: { createdAt: "asc" } }),
      db.childBadge.findMany({ where: { childId } }),
      db.childInventory.findMany({ where: { childId } }),
      db.childActiveDay.findMany({ where: { childId }, orderBy: { localDate: "asc" } }),
    ]);

    const entitlements: Entitlement[] = entitlementRows.map((e) => ({
      offering: e.offeringKey as OfferingKey,
      status: e.status as Entitlement["status"],
      sourceOrderId: e.sourceOrderId ?? undefined,
    }));

    const metrics: Record<string, number> = {};
    for (const m of metricRows) {
      metrics[m.metric] = m.value;
    }

    const awards = new Set<string>();
    for (const ev of eventRows) awards.add("evt|" + ev.id);
    for (const aw of awardRows) awards.add(aw.capKey);
    for (const en of entityRows) awards.add("m|" + en.metric + "|" + en.entity);

    const ledger: LedgerEntry[] = ledgerRows.map((l) => {
      const rule = REWARD_RULES.find((r) => r.id === l.ruleId);
      const isSpend = l.delta < 0;
      const isBadge = l.ruleId === "badge_bonus" || l.ruleId.startsWith("badge-");
      return {
        id: l.id,
        childId,
        delta: l.delta,
        reason: isSpend ? "shop_purchase" : isBadge ? "badge_bonus" : "rule",
        ruleId: !isSpend && !isBadge ? l.ruleId : undefined,
        badgeId: isBadge ? l.refId ?? undefined : undefined,
        shopItemId: isSpend ? l.refId ?? undefined : undefined,
        eventId: !isSpend && !isBadge ? l.refId ?? undefined : undefined,
        offering: rule?.offering,
        createdAt: l.createdAt.toISOString(),
      };
    });

    const earnedBadges: Record<string, string> = {};
    const sharedBadges: string[] = [];
    for (const b of badgeRows) {
      earnedBadges[b.badgeId] = b.earnedAt.toISOString();
      if (b.sharedWithParent) sharedBadges.push(b.badgeId);
    }

    const freeInventory = SHOP_ITEMS.filter((i) => i.freeOnSignup).map((i) => i.id);
    const inventorySet = new Set([...freeInventory, ...inventoryRows.map((i) => i.shopItemId)]);

    return {
      childId,
      ageBand: ageToAgeBand(child.age),
      entitlements,
      metrics,
      awards,
      ledger,
      earnedBadges,
      inventory: Array.from(inventorySet),
      sharedBadges,
      activeDates: activeDayRows.map((d) => d.localDate),
    };
  }

  static serializeState(state: ChildRewardsState) {
    return {
      ...state,
      awards: Array.from(state.awards),
    };
  }

  static async getCatalog() {
    const [offerings, levels, rules, badges, shopItems] = await Promise.all([
      prisma.offering.findMany(),
      prisma.gardenLevel.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.rewardRule.findMany({ where: { active: true } }),
      prisma.rewardBadge.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
      prisma.shopItem.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    ]);

    return {
      offerings: offerings.length ? offerings : OFFERINGS,
      levels: levels.length ? levels : GARDEN_LEVELS,
      rules: rules.length ? rules : REWARD_RULES,
      badges: badges.length ? badges : BADGES,
      shopItems: shopItems.length ? shopItems : SHOP_ITEMS,
    };
  }

  static async getState(userId: string, childId?: string, parentView = false) {
    const child = await this.resolveChild(userId, childId);
    await this.syncLegacyEntitlements(userId, child.id);
    await this.syncLegacyProgress(userId, child.id);

    const [state, wishes] = await Promise.all([
      this.loadStateTx(prisma, child),
      prisma.childWish.findMany({
        where: { childId: child.id },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const visibleState = parentView ? {
      ...state,
      metrics: visibleProgressMetrics(state.metrics),
      ledger: [],
      awards: new Set<string>(),
      earnedBadges: Object.fromEntries(Object.entries(state.earnedBadges).filter(([id]) => state.sharedBadges.includes(id))),
      activeDates: state.activeDates,
    } : state;

    return {
      child: {
        id: child.id,
        name: child.name,
        age: child.age,
        ageBand: state.ageBand,
        avatar: child.avatar,
        avatarLook: child.avatarLook,
      },
      state: this.serializeState(visibleState),
      wallet: walletSummary(state),
      badges: badgeProgress(state).filter((badge) => !parentView || (badge.earned && state.sharedBadges.includes(badge.badge.id))),
      flowers: gardenFlowers(state),
      wishes,
    };
  }

  static async recordEvent(
    userId: string,
    input: {
      childId?: string;
      id?: string;
      type: EventType;
      occurredAt?: string;
      localDate?: string;
      payload?: Record<string, string | number | boolean>;
    },
    options?: { skipEntitlementSync?: boolean }
  ) {
    const child = await this.resolveChild(userId, input.childId);
    if (!options?.skipEntitlementSync) {
      await this.syncLegacyEntitlements(userId, child.id);
    }

    const now = input.occurredAt ? new Date(input.occurredAt) : new Date();
    const localDate = input.localDate || toIsoDate(now);
    const eventId = input.id || crypto.randomUUID();

    const event: LearningEvent = {
      id: eventId,
      childId: child.id,
      type: input.type,
      occurredAt: now.toISOString(),
      localDate,
      payload: input.payload ?? {},
    };

    const outcome = await prisma.$transaction(
      async (tx) => {
        const state = await this.loadStateTx(tx, child);
        const prevMetrics = { ...state.metrics };
        const prevAwards = new Set(state.awards);
        const prevBadges = { ...state.earnedBadges };
        const prevDates = new Set(state.activeDates);

        const result = processEvent(state, event);

        if (!result.accepted) {
          return { result, state };
        }

        const metricUpserts = Object.entries(state.metrics)
          .filter(([metric, value]) => prevMetrics[metric] !== value)
          .map(([metric, value]) =>
            tx.childMetric.upsert({
              where: { childId_metric: { childId: child.id, metric } },
              update: { value },
              create: { childId: child.id, metric, value },
            })
          );

        const metricEntities: Array<{ childId: string; metric: string; entity: string }> = [];
        const rewardAwards: Array<{ childId: string; ruleId: string; capKey: string }> = [];
        for (const aw of state.awards) {
          if (prevAwards.has(aw)) continue;
          if (aw.startsWith("m|")) {
            const rest = aw.slice(2);
            const sep = rest.indexOf("|");
            if (sep > 0) {
              metricEntities.push({
                childId: child.id,
                metric: rest.slice(0, sep),
                entity: rest.slice(sep + 1),
              });
            }
          } else if (!aw.startsWith("evt|")) {
            rewardAwards.push({
              childId: child.id,
              ruleId: aw.split("|")[0] || "rule",
              capKey: aw,
            });
          }
        }

        const ledgerEntries = result.ledger.map((entry) => ({
          id: entry.id,
          learnerId: child.id,
          ruleId: entry.ruleId || entry.reason,
          delta: entry.delta,
          refId: entry.eventId || entry.badgeId || null,
          createdAt: new Date(entry.createdAt),
        }));

        const newBadges = result.newBadges
          .filter((badgeId) => !prevBadges[badgeId])
          .map((badgeId) => {
            const badgeDef = BADGES.find((b) => b.id === badgeId);
            return {
              childId: child.id,
              badgeId,
              earnedAt: new Date(state.earnedBadges[badgeId] || now.toISOString()),
              sharedWithParent: badgeDef?.showToParentDefault ?? true,
            };
          });

        const newActiveDates = state.activeDates
          .filter((d) => !prevDates.has(d))
          .map((localDate) => ({ childId: child.id, localDate }));

        const wallet = walletSummary(state);

        await Promise.all([
          tx.learningEvent.upsert({
            where: { id: event.id },
            update: {},
            create: {
              id: event.id,
              childId: child.id,
              type: event.type,
              occurredAt: now,
              localDate,
              payload: (event.payload ?? {}) as object,
              result: result as object,
            },
          }),
          ...metricUpserts,
          ...(metricEntities.length
            ? [tx.childMetricEntity.createMany({ data: metricEntities, skipDuplicates: true })]
            : []),
          ...(rewardAwards.length
            ? [tx.rewardAward.createMany({ data: rewardAwards, skipDuplicates: true })]
            : []),
          ...(ledgerEntries.length
            ? [tx.learnerPetalLedger.createMany({ data: ledgerEntries, skipDuplicates: true })]
            : []),
          ...(newBadges.length
            ? [tx.childBadge.createMany({ data: newBadges, skipDuplicates: true })]
            : []),
          ...(newActiveDates.length
            ? [tx.childActiveDay.createMany({ data: newActiveDates, skipDuplicates: true })]
            : []),
          tx.childWallet.upsert({
            where: { childId: child.id },
            update: {
              balance: wallet.balance,
              lifetimeEarned: wallet.lifetimeEarned,
              spent: wallet.spent,
              levelId: wallet.level.id,
            },
            create: {
              childId: child.id,
              balance: wallet.balance,
              lifetimeEarned: wallet.lifetimeEarned,
              spent: wallet.spent,
              levelId: wallet.level.id,
            },
          }),
          tx.learnerProfile.update({
            where: { id: child.id },
            data: {
              petalsCount: wallet.balance,
              flowersCount: gardenFlowers(state),
              streakDays: state.activeDates.length,
              lastActiveAt: now,
            },
          }),
        ]);

        return { result, state };
      },
      { maxWait: 10000, timeout: 20000 }
    );

    return {
      result: outcome.result,
      wallet: walletSummary(outcome.state),
      badges: badgeProgress(outcome.state),
      flowers: gardenFlowers(outcome.state),
      state: this.serializeState(outcome.state),
    };
  }

  static async purchaseShopItem(userId: string, childId: string | undefined, itemId: string) {
    const child = await this.resolveChild(userId, childId);

    const outcome = await prisma.$transaction(
      async (tx) => {
        const state = await this.loadStateTx(tx, child);
        const res = purchase(state, itemId, new Date().toISOString());
        if (!res.ok) {
          throw new AppError(
            res.error === "badge_required"
              ? "Earn the required badge first to unlock this item."
              : res.error === "insufficient_petals"
              ? "Not enough petals yet."
              : res.error === "already_owned"
              ? "You already own this item."
              : "Shop item not found.",
            400
          );
        }

        const lastEntry = res.entry;
        const wallet = walletSummary(state);

        await Promise.all([
          tx.childInventory.upsert({
            where: { childId_shopItemId: { childId: child.id, shopItemId: itemId } },
            update: {},
            create: { childId: child.id, shopItemId: itemId },
          }),
          tx.learnerPetalLedger.create({
            data: {
              id: lastEntry.id,
              learnerId: child.id,
              ruleId: "shop_purchase",
              delta: lastEntry.delta,
              refId: itemId,
              createdAt: new Date(lastEntry.createdAt),
            },
          }),
          tx.childWallet.upsert({
            where: { childId: child.id },
            update: {
              balance: wallet.balance,
              lifetimeEarned: wallet.lifetimeEarned,
              spent: wallet.spent,
              levelId: wallet.level.id,
            },
            create: {
              childId: child.id,
              balance: wallet.balance,
              lifetimeEarned: wallet.lifetimeEarned,
              spent: wallet.spent,
              levelId: wallet.level.id,
            },
          }),
          tx.learnerProfile.update({
            where: { id: child.id },
            data: { petalsCount: wallet.balance },
          }),
        ]);

        return { state, wallet };
      },
      { maxWait: 10000, timeout: 15000 }
    );

    return {
      ok: true,
      itemId,
      wallet: outcome.wallet,
      inventory: outcome.state.inventory,
      state: this.serializeState(outcome.state),
    };
  }

  static async toggleBadgeShare(
    userId: string,
    childId: string | undefined,
    badgeId: string,
    shared: boolean
  ) {
    const child = await this.resolveChild(userId, childId);
    const updated = await prisma.childBadge.updateMany({
      where: { childId: child.id, badgeId },
      data: { sharedWithParent: shared },
    });
    if (updated.count === 0) {
      throw new AppError("Earned badge not found.", 404);
    }
    return { badgeId, sharedWithParent: shared };
  }

  static async getWishes(userId: string, childId?: string) {
    const child = await this.resolveChild(userId, childId);
    const wishes = await prisma.childWish.findMany({
      where: { childId: child.id },
      orderBy: { createdAt: "desc" },
    });
    return { childId: child.id, wishes };
  }

  static async createWish(userId: string, childId: string | undefined, offeringKey: string) {
    const child = await this.resolveChild(userId, childId);
    const wish = await prisma.childWish.upsert({
      where: { childId_offeringKey: { childId: child.id, offeringKey } },
      update: { status: "open" },
      create: { childId: child.id, offeringKey, status: "open" },
    });
    return wish;
  }

  static async updateWishStatus(
    userId: string,
    childId: string | undefined,
    offeringKey: string,
    status: "open" | "fulfilled" | "dismissed"
  ) {
    const child = await this.resolveChild(userId, childId);
    const wish = await prisma.childWish.update({
      where: { childId_offeringKey: { childId: child.id, offeringKey } },
      data: { status },
    });
    return wish;
  }

  static async updateAvatar(
    userId: string,
    childId: string | undefined,
    look: Record<string, unknown>
  ) {
    const child = await this.resolveChild(userId, childId);
    const updated = await prisma.learnerProfile.update({
      where: { id: child.id },
      data: { avatarLook: look as object },
      select: { id: true, name: true, avatarLook: true },
    });
    return updated;
  }

  static async redeemGiftCode(userId: string, code: string, childId?: string) {
    const child = await this.resolveChild(userId, childId);
    const normalized = code.trim().toUpperCase();

    const gift = await prisma.giftCode.findUnique({ where: { code: normalized } });
    if (!gift) {
      throw new AppError("Gift code not found.", 404);
    }
    if (gift.status !== "ACTIVE") {
      throw new AppError("This gift code has already been redeemed or expired.", 400);
    }

        await prisma.$transaction(async (tx) => {
          const claim = await tx.giftCode.updateMany({
            where: { id: gift.id, status: "ACTIVE" },
            data: {
              status: "REDEEMED",
              redeemedByUserId: userId,
              redeemedAt: new Date(),
            },
          });
          if (claim.count !== 1) {
            throw new AppError("This gift code has already been redeemed or expired.", 400);
          }

          for (const offeringKey of gift.offeringKeys) {
            await tx.childEntitlement.upsert({
              where: { childId_offeringKey: { childId: child.id, offeringKey } },
              update: { status: "active" },
              create: { childId: child.id, offeringKey, status: "active" },
            });
            await tx.childWish.updateMany({
              where: { childId: child.id, offeringKey, status: "open" },
              data: { status: "fulfilled" },
            });
          }
        });

    return {
      redeemed: true,
      code: normalized,
      childId: child.id,
      offeringKeys: gift.offeringKeys,
      recipientNote: gift.recipientNote,
    };
  }

  static async getFamilyCatalog(userId: string, childId?: string) {
    const child = await this.resolveChild(userId, childId);
    await this.syncLegacyEntitlements(userId, child.id);

    const entitlements = await prisma.childEntitlement.findMany({
      where: { childId: child.id },
    });
    const ownedSet = new Set(
      entitlements.filter((e) => e.status === "active" || e.status === "awaiting_delivery").map((e) => e.offeringKey)
    );

    const singlePriceMap: Record<string, number> = {};
    for (const p of FAMILY_SHOP_PRODUCTS) {
      if (p.type === "offering" && p.offeringKey) {
        singlePriceMap[p.offeringKey] = p.priceInr;
      }
    }

    const items = FAMILY_SHOP_PRODUCTS.map((p) => {
      const missing = p.includes.filter((k) => !ownedSet.has(k));
      const ownedCount = p.includes.length - missing.length;

      let payTheDifferenceInr = p.priceInr;
      if (missing.length === 0) {
        payTheDifferenceInr = 0;
      } else if (p.type === "bundle" && ownedCount > 0) {
        const credit = p.includes
          .filter((k) => ownedSet.has(k))
          .reduce((acc, k) => acc + (singlePriceMap[k] || 0), 0);
        payTheDifferenceInr = Math.max(199, p.priceInr - Math.round(credit * 0.75));
      }

      return {
        ...p,
        owned: missing.length === 0,
        partiallyOwned: ownedCount > 0 && missing.length > 0,
        missingOfferings: missing,
        payTheDifferenceInr,
      };
    });

    return {
      childId: child.id,
      ownedOfferings: Array.from(ownedSet),
      items,
    };
  }

  static async getGrowthReport(userId: string, childId?: string) {
    const child = await this.resolveChild(userId, childId);
    await this.syncLegacyEntitlements(userId, child.id);

    const [state, wishes] = await Promise.all([
      this.loadStateTx(prisma, child),
      prisma.childWish.findMany({ where: { childId: child.id } }),
    ]);

    const wallet = walletSummary(state);
    const badges = badgeProgress(state).filter(
      (b) => b.earned && state.sharedBadges.includes(b.badge.id)
    );

    return {
      child: {
        id: child.id,
        name: child.name,
        age: child.age,
        ageBand: state.ageBand,
      },
      wallet,
      flowers: gardenFlowers(state),
      entitlements: state.entitlements,
      sharedBadges: badges,
      metrics: visibleProgressMetrics(state.metrics),
      wishes: wishes.filter((w) => w.status === "open"),
    };
  }
}
