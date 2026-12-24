import { ProductType } from "@prisma/client";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";

const PRODUCT_TO_BOOK_SLUG: Record<string, string> = {
  "the-awkward-age-ebook": "awkward-age",
  "awkward-age": "awkward-age",
  "my-body-my-bubble-ebook": "my-body-my-bubble",
  "my-body-my-bubble": "my-body-my-bubble",
};

const INTERACTIVE_READERS: Record<string, { assetBase: string; totalPages: number }> = {
  "awkward-age": {
    assetBase: "/books/awkward-age",
    totalPages: 232,
  },
  "my-body-my-bubble": {
    assetBase: "/my-body-my-bubble",
    totalPages: 61,
  },
};
const OFFERING_PRODUCT_SLUG: Record<string, string> = {
  ebook: "the-awkward-age-ebook",
  bubble: "my-body-my-bubble-ebook",
};

export interface PurchasedEbookItem {
  bookSlug: string;
  productId: string;
  productSlug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  imageUrl: string | null;
  ageRange: string | null;
  totalPages: number | null;
  hasInteractiveReader: boolean;
  purchasedAt: string | null;
  state: Record<string, unknown> | null;
  badgesEarned: Array<{ badgeId: string; earnedAt: string }>;
}

function resolveBookSlug(productSlug?: string | null): string | null {
  if (!productSlug) return null;
  const normalized = productSlug.trim().toLowerCase();
  if (PRODUCT_TO_BOOK_SLUG[normalized]) return PRODUCT_TO_BOOK_SLUG[normalized];
  if (normalized.endsWith("-ebook")) return normalized.replace(/-ebook$/, "");
  return normalized;
}

export class EbooksService {
  /**
   * Resolves all eBooks unlocked by the user's completed/valid orders (including COMBO bundles).
   */
  static async getLibrary(userId: string, learnerId?: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!user) throw new AppError("User not found", 404);

    // Verify learner belongs to user if specified; otherwise pick first learner
    const activeLearner = learnerId
      ? await prisma.learnerProfile.findFirst({
          where: { id: learnerId, parentId: userId },
        })
      : await prisma.learnerProfile.findFirst({
          where: { parentId: userId },
          orderBy: { createdAt: "asc" },
        });

    if (learnerId && !activeLearner) {
      throw new AppError("Learner profile not found for this account", 403);
    }

    const orders = await prisma.order.findMany({
      where: {
        userId,
        isActive: true,
        orderStatus: { not: "CANCELLED" },
        paymentStatus: "COMPLETED",
      },
      include: {
        items: {
          include: { product: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const ebookMap = new Map<string, Omit<PurchasedEbookItem, "state" | "badgesEarned">>();

    // Collect any bundle eBook slugs so we can hydrate their Product metadata in one query
    const bundleEbookSlugs = new Set<string>();
    for (const order of orders) {
      for (const item of order.items) {
        const prod = item.product;
        if (!prod) continue;
        if (prod.type === ProductType.COMBO && Array.isArray(prod.bundleItems)) {
          for (const bi of prod.bundleItems as Array<{ slug?: string; type?: string }>) {
            if (bi?.type === "EBOOK" && bi.slug) {
              bundleEbookSlugs.add(bi.slug);
            }
          }
        }
      }
    }

    const bundleProducts =
      bundleEbookSlugs.size > 0
        ? await prisma.product.findMany({
            where: { slug: { in: Array.from(bundleEbookSlugs) } },
          })
        : [];
    const bundleProductBySlug = new Map(bundleProducts.map((p) => [p.slug || "", p]));

    for (const order of orders) {
      for (const item of order.items) {
        const prod = item.product;
        if (!prod) continue;

        if (prod.type === ProductType.EBOOK) {
          const bookSlug = resolveBookSlug(prod.slug);
          if (bookSlug && !ebookMap.has(bookSlug)) {
            ebookMap.set(bookSlug, {
              bookSlug,
              productId: prod.id,
              productSlug: prod.slug || bookSlug,
              title: prod.title,
              subtitle: prod.subtitle,
              description: prod.description,
              imageUrl: prod.imageUrl,
              ageRange: prod.ageRange,
              totalPages: INTERACTIVE_READERS[bookSlug]?.totalPages ?? prod.totalPages,
              hasInteractiveReader: Boolean(INTERACTIVE_READERS[bookSlug]),
              purchasedAt: order.createdAt.toISOString(),
            });
          }
        } else if (prod.type === ProductType.COMBO && Array.isArray(prod.bundleItems)) {
          for (const bi of prod.bundleItems as Array<{ slug?: string; title?: string; type?: string }>) {
            if (bi?.type !== "EBOOK" || !bi.slug) continue;
            const bookSlug = resolveBookSlug(bi.slug);
            if (!bookSlug || ebookMap.has(bookSlug)) continue;
            const linkedProd = bundleProductBySlug.get(bi.slug);
            ebookMap.set(bookSlug, {
              bookSlug,
              productId: linkedProd?.id || prod.id,
              productSlug: linkedProd?.slug || bi.slug,
              title: linkedProd?.title || bi.title || prod.title,
              subtitle: linkedProd?.subtitle || prod.subtitle,
              description: linkedProd?.description || prod.description,
              imageUrl: linkedProd?.imageUrl || prod.imageUrl,
              ageRange: linkedProd?.ageRange || prod.ageRange,
              totalPages: INTERACTIVE_READERS[bookSlug]?.totalPages ?? linkedProd?.totalPages ?? null,
              hasInteractiveReader: Boolean(INTERACTIVE_READERS[bookSlug]),
              purchasedAt: order.createdAt.toISOString(),
            });
          }
        }
      }
    }

    // Gifts and other grants can unlock an eBook without an order for this account.
    if (activeLearner) {
      const grants = await prisma.childEntitlement.findMany({
        where: { childId: activeLearner.id, status: "active", offeringKey: { in: Object.keys(OFFERING_PRODUCT_SLUG) } },
        select: { offeringKey: true },
      });
      const slugs = grants.flatMap(({ offeringKey }) => {
        const slug = OFFERING_PRODUCT_SLUG[offeringKey];
        const bookSlug = resolveBookSlug(slug);
        return slug && bookSlug && !ebookMap.has(bookSlug) ? [slug] : [];
      });
      const products = slugs.length ? await prisma.product.findMany({
        where: { slug: { in: slugs }, type: ProductType.EBOOK },
      }) : [];
      for (const product of products) {
        const bookSlug = resolveBookSlug(product.slug);
        if (!bookSlug) continue;
        ebookMap.set(bookSlug, {
          bookSlug,
          productId: product.id,
          productSlug: product.slug || bookSlug,
          title: product.title,
          subtitle: product.subtitle,
          description: product.description,
          imageUrl: product.imageUrl,
          ageRange: product.ageRange,
          totalPages: INTERACTIVE_READERS[bookSlug]?.totalPages ?? product.totalPages,
          hasInteractiveReader: Boolean(INTERACTIVE_READERS[bookSlug]),
          purchasedAt: null,
        });
      }
    }

    const bookSlugs = Array.from(ebookMap.keys());
    const [states, badges] =
      activeLearner && bookSlugs.length > 0
        ? await Promise.all([
            prisma.ebookReaderState.findMany({
              where: { learnerId: activeLearner.id, bookSlug: { in: bookSlugs } },
            }),
            prisma.ebookBadgeAward.findMany({
              where: { learnerId: activeLearner.id, bookSlug: { in: bookSlugs } },
              orderBy: { earnedAt: "desc" },
            }),
          ])
        : [[], []];

    const stateBySlug = new Map(states.map((s) => [s.bookSlug, s.state as Record<string, unknown>]));
    const badgesBySlug = new Map<string, Array<{ badgeId: string; earnedAt: string }>>();
    for (const b of badges) {
      const list = badgesBySlug.get(b.bookSlug) || [];
      list.push({ badgeId: b.badgeId, earnedAt: b.earnedAt.toISOString() });
      badgesBySlug.set(b.bookSlug, list);
    }

    const ebooks: PurchasedEbookItem[] = Array.from(ebookMap.values()).map((book) => ({
      ...book,
      state: stateBySlug.get(book.bookSlug) ?? null,
      badgesEarned: badgesBySlug.get(book.bookSlug) ?? [],
    }));

    return {
      learner: activeLearner
        ? {
            id: activeLearner.id,
            name: activeLearner.name,
            age: activeLearner.age,
            avatar: activeLearner.avatar,
          }
        : null,
      ebooks,
    };
  }

  private static async assertBookAccessAndLearner(userId: string, bookSlug: string, learnerId: string) {
    const [user, learner] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } }),
      prisma.learnerProfile.findFirst({ where: { id: learnerId, parentId: userId } }),
    ]);

    if (!user) throw new AppError("User not found", 404);
    if (!learner) throw new AppError("Learner profile not found for this account", 403);

    if (user.role === "ADMIN") {
      return { user, learner, hasAccess: true };
    }

    const library = await this.getLibrary(userId, learnerId);
    const hasAccess = library.ebooks.some((e) => e.bookSlug === bookSlug);
    return { user, learner, hasAccess };
  }

  static async getReaderState(userId: string, bookSlug: string, learnerId: string) {
    const { learner, hasAccess } = await this.assertBookAccessAndLearner(userId, bookSlug, learnerId);
    if (!hasAccess) {
      return {
        hasAccess: false,
        learner: { id: learner.id, name: learner.name },
        state: null,
      };
    }

    const record = await prisma.ebookReaderState.findUnique({
      where: { learnerId_bookSlug: { learnerId: learner.id, bookSlug } },
    });

    return {
      hasAccess: true,
      learner: { id: learner.id, name: learner.name },
      state: (record?.state as Record<string, unknown>) ?? {},
    };
  }

  static async saveReaderState(
    userId: string,
    bookSlug: string,
    learnerId: string,
    state: Record<string, unknown>
  ) {
    const { learner, hasAccess } = await this.assertBookAccessAndLearner(userId, bookSlug, learnerId);
    if (!hasAccess) {
      throw new AppError("Purchase required to save eBook progress", 403);
    }

    await prisma.$transaction([
      prisma.ebookReaderState.upsert({
        where: { learnerId_bookSlug: { learnerId: learner.id, bookSlug } },
        create: {
          userId,
          learnerId: learner.id,
          bookSlug,
          state: state as any,
        },
        update: {
          state: state as any,
        },
      }),
      prisma.learnerProfile.update({
        where: { id: learner.id },
        data: { lastActiveAt: new Date() },
      }),
    ]);

    return { ok: true };
  }

  static async recordEvent(
    userId: string,
    bookSlug: string,
    learnerId: string,
    event: {
      type: "badge_earned" | "activity_completed" | "chapter_completed" | "book_completed";
      at: string;
      badge?: string;
      title?: string;
      activity?: string;
      chapter?: number;
    }
  ) {
    const { learner, hasAccess } = await this.assertBookAccessAndLearner(userId, bookSlug, learnerId);
    if (!hasAccess) {
      throw new AppError("Purchase required to record eBook events", 403);
    }

    if (event.type === "badge_earned" && event.badge) {
      const VALID_EBOOK_BADGE = /^[a-z0-9][a-z0-9_-]{1,40}$/i;
      if (!VALID_EBOOK_BADGE.test(event.badge)) {
        throw new AppError("Invalid badge identifier", 400);
      }
      // Cap total distinct eBook badge awards per learner per book to prevent unlimited petal farming
      const awardCount = await prisma.ebookBadgeAward.count({
        where: { learnerId: learner.id, bookSlug },
      });
      if (awardCount >= 16) {
        return { recorded: true, capped: true };
      }

      const earnedAt = Number.isNaN(Date.parse(event.at)) ? new Date() : new Date(event.at);
      const existing = await prisma.ebookBadgeAward.findUnique({
        where: {
          learnerId_bookSlug_badgeId: {
            learnerId: learner.id,
            bookSlug,
            badgeId: event.badge,
          },
        },
      });

      if (!existing) {
        await prisma.$transaction([
          prisma.ebookBadgeAward.create({
            data: {
              userId,
              learnerId: learner.id,
              bookSlug,
              badgeId: event.badge,
              earnedAt,
            },
          }),
          prisma.learnerProfile.update({
            where: { id: learner.id },
            data: {
              petalsCount: { increment: 10 },
              lastActiveAt: new Date(),
            },
          }),
        ]);
      }
    } else {
      await prisma.learnerProfile.update({
        where: { id: learner.id },
        data: { lastActiveAt: new Date() },
      });
    }

    return { ok: true };
  }
}
