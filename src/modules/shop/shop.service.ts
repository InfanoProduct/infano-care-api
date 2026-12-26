import { prisma } from "../../db/client.js";
import Razorpay from "razorpay";
import { env, isProd } from "../../config/env.js";
import crypto from "crypto";
import { logger } from "../../config/logger.js";
import { PaymentMethod, PaymentStatus, OrderStatus, CouponType, ProductFormat, ProductType } from "@prisma/client";
import { normalizePhone } from "../../common/utils/phone.js";
import { NotificationDispatcher } from "../notifications/notifications.service.js";
import { formatOrderCode } from "../support/support.service.js";
import { v4 as uuidv4 } from "uuid";
import {
  CheckoutPaymentIntent,
  OrderApplicationContextShippingPreference,
  OrderApplicationContextUserAction,
} from "@paypal/paypal-server-sdk";
import { getPaypalOrdersController, getPaypalAccessToken, PAYPAL_API_BASE } from "../../config/paypal.js";
import { verifyPaypalWebhookSignature } from "../../common/utils/paypal-webhook.js";
import { AppError } from "../../common/middleware/errorHandler.js";

const razorpay = new Razorpay({
  key_id: env.RAZORPAY_KEY_ID || "",
  key_secret: env.RAZORPAY_KEY_SECRET || "",
});

const DIGITAL_GST_RATE = 0.18; // 18% GST for eBooks/PDFs (OIDAR/Service) & digital courses (SAC 999293/999294). Printed books (HSN 4901) are 0% Exempt.

function getPhoneMatchVariants(phone?: string | null): string[] {
  if (!phone) return [];

  const candidates = new Set<string>();
  const cleaned = String(phone).replace(/[^\d+]/g, '').trim();
  if (!cleaned) return [];

  const normalized = normalizePhone(cleaned);
  if (normalized) candidates.add(normalized);

  const withoutPlus = normalized.replace(/^\+/, '');
  if (withoutPlus) candidates.add(withoutPlus);

  if (withoutPlus.startsWith('91')) {
    const local = withoutPlus.slice(2);
    candidates.add(local);
    candidates.add(`+${withoutPlus}`);
    candidates.add(`+91${local}`);
  }

  if (normalized.startsWith('+91')) {
    const local = normalized.slice(3);
    candidates.add(local);
    candidates.add(`91${local}`);
  }

  return [...candidates].filter(Boolean);
}

async function resolveUserByPhone(tx: any, phone?: string | null, fallbackName?: string) {
  const variants = getPhoneMatchVariants(phone);
  if (variants.length === 0) return null;

  const existingUser = await tx.user.findFirst({
    where: {
      OR: variants.map((variant) => ({ phone: variant })),
    },
  });

  if (existingUser) return existingUser;

  const normalized = normalizePhone(String(phone).trim());
  if (!normalized) return null;

  const createdUser = await tx.user.create({
    data: {
      phone: normalized,
      accountStatus: 'PENDING_SETUP',
      onboardingStep: 1,
      role: 'PARENT',
      profile: {
        create: {
          displayName: fallbackName || 'Parent',
          totalPoints: 0,
        },
      },
    },
  });

  return createdUser;
}

// Fast in-memory TTL cache for high-traffic catalog endpoints
const cacheStore = new Map<string, { data: any; expiry: number }>();

function getCached<T>(key: string): T | null {
  const item = cacheStore.get(key);
  if (!item) return null;
  if (Date.now() > item.expiry) {
    cacheStore.delete(key);
    return null;
  }
  return item.data as T;
}

function setCached(key: string, data: any, ttlSeconds = 60) {
  cacheStore.set(key, { data, expiry: Date.now() + ttlSeconds * 1000 });
}

export function invalidateShopCache() {
  cacheStore.clear();
}

export class ShopService {
  static async getProducts() {
    const cacheKey = "shop:products:active";
    const cached = getCached<any[]>(cacheKey);
    if (cached) return cached;

    const products = await prisma.product.findMany({
      where: {
        isActive: true,
        NOT: [
          { id: { endsWith: "-private" } },
          { id: { endsWith: "-group" } }
        ]
      },
      orderBy: { createdAt: "asc" },
    });
    const coupon = await prisma.discountCoupon.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    });
    const result = products.map(product => ({ ...product, coupon }));
    setCached(cacheKey, result, 60);
    return result;
  }

  static async getProduct(id: string) {
    const cacheKey = `shop:product:${id}`;
    const cached = getCached<any>(cacheKey);
    if (cached) return cached;

    let product = await prisma.product.findFirst({
      where: {
        isActive: true,
        OR: [
          { id },
          { slug: id }
        ]
      }
    }).catch(() => null);

    if (!product) {
      const allProducts = await prisma.product.findMany({ where: { isActive: true } });
      const normalizedQuery = id.toLowerCase().trim();
      const matched = allProducts.find((p) => {
        const titleSlug = p.title
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
        const productSlug = (p.slug || '').toLowerCase().trim();
        return (
          p.id === id ||
          (productSlug && productSlug === normalizedQuery) ||
          titleSlug === normalizedQuery ||
          normalizedQuery.startsWith(titleSlug) ||
          titleSlug.startsWith(normalizedQuery)
        );
      });
      product = (matched ?? null) as typeof product;
    }
    if (!product) return null;
    const coupon = await prisma.discountCoupon.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    });
    const result = { ...product, coupon };
    setCached(cacheKey, result, 60);
    return result;
  }

  static getBooks = ShopService.getProducts;
  static getBook = ShopService.getProduct;

  static async validateCoupon(code: string, amount: number) {
    const normalizedCode = String(code || "").trim().toUpperCase();
    if (!normalizedCode) throw new Error("Please enter a coupon code");

    const orderAmount = typeof amount === "number" && Number.isFinite(amount) ? Math.max(0, amount) : 0;

    const coupon = await prisma.discountCoupon.findFirst({
      where: {
        code: { equals: normalizedCode, mode: "insensitive" },
        isActive: true,
      },
    });

    if (!coupon) throw new Error("Invalid or inactive coupon");
    if (coupon.expiryDate && coupon.expiryDate < new Date()) throw new Error("Coupon has expired");
    if (coupon.usedCount >= coupon.usageLimit) throw new Error("Coupon usage limit reached");
    if (orderAmount < coupon.minOrderAmount) throw new Error(`Minimum order amount for this coupon is ₹${coupon.minOrderAmount}`);

    let discount = 0;
    if (coupon.type === CouponType.PERCENTAGE) {
      discount = (orderAmount * coupon.value) / 100;
      if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
    } else {
      discount = Math.min(coupon.value, orderAmount);
    }

    return { coupon, discountAmount: Math.max(0, Math.round(discount)) };
  }

  static async createOrder(data: {
    userId?: string;
    guestEmail?: string;
    guestName?: string;
    guestPhone?: string;
    shippingAddress?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    paymentMethod: PaymentMethod;
    items: { productId?: string; bookId?: string; quantity: number }[];
    couponCode?: string;
    gstNumber?: string;
    comments?: string;
    currency?: string;
    country?: string;
  }) {
    const result = await prisma.$transaction(async (tx) => {
      // Resolve valid userId by explicit auth user first, then by canonical phone identity.
    let resolvedUserId: string | undefined = undefined;
    // Note: authenticated userId is supplied from JWT middleware by the controller (never blindly trusted from public req.body)
      if (data.userId && typeof data.userId === "string" && data.userId.trim() !== "" && data.userId !== "null" && data.userId !== "undefined") {
        const userExists = await tx.user.findUnique({
          where: { id: data.userId }
        });
        if (userExists) {
          resolvedUserId = data.userId;
        }
      }

      if (!resolvedUserId && data.guestPhone) {
        const phoneUser = await resolveUserByPhone(tx, data.guestPhone, data.guestName || 'Parent');
        if (phoneUser) {
          resolvedUserId = phoneUser.id;
        }
      }

      // Use Zod-validated country and derive currency strictly server-side (prevents currency arbitrage)
      let country = (data.country || "IN").toUpperCase();
      if (country === "GB") country = "UK";
      if (country !== "IN" && country !== "US" && country !== "UK") country = "IN";

      const resolvedCurrency = country === "US" ? "USD" : country === "UK" ? "GBP" : "INR";
      const isInternational = country === "US" || country === "UK";

      // Generate order ID
      const orderId = uuidv4();

      // Pre-load already-owned product slugs & prices ONLY for JWT-authenticated users so bundle upgrades
      // skip shipping for already-owned physical items and apply pay-the-difference credit without guestPhone spoofing.
      const isAuthenticatedBuyer = Boolean(data.userId && resolvedUserId === data.userId);
      const ownedSlugPaidMap = new Map<string, number>();
      if (resolvedUserId && isAuthenticatedBuyer) {
        const [pastOrders, pastCourseEnrollments] = await Promise.all([
          tx.order.findMany({
            where: {
              userId: resolvedUserId,
              isActive: true,
              orderStatus: { not: "CANCELLED" },
              OR: [
                { paymentStatus: PaymentStatus.COMPLETED },
                { paymentMethod: PaymentMethod.COD, orderStatus: OrderStatus.DELIVERED },
              ],
            },
            include: {
              items: {
                include: {
                  product: {
                    select: { id: true, slug: true, type: true, price: true, bundleItems: true },
                  },
                },
              },
            },
          }),
          tx.courseEnrollment.findMany({
            where: { userId: resolvedUserId, status: "ACTIVE" },
            select: { courseId: true, pricePaid: true },
          }),
        ]);

        // Pre-fetch catalog prices for component slugs inside past combos for proportional credit weighting
        const pastComboSlugs = new Set<string>();
        for (const pastOrder of pastOrders) {
          for (const pastItem of pastOrder.items) {
            const p = pastItem.product;
            if (p?.type === ProductType.COMBO && Array.isArray(p.bundleItems)) {
              for (const part of p.bundleItems as any[]) {
                const s = String(part?.slug || "").trim();
                if (s) pastComboSlugs.add(s);
              }
            }
          }
        }
        const pastSlugCatalogPrice = new Map<string, number>();
        if (pastComboSlugs.size > 0) {
          const componentProds = await tx.product.findMany({
            where: { slug: { in: Array.from(pastComboSlugs) } },
            select: { slug: true, price: true },
          });
          for (const cp of componentProds) {
            if (cp.slug) pastSlugCatalogPrice.set(cp.slug, Number(cp.price || 0));
          }
        }

        for (const pastOrder of pastOrders) {
          for (const pastItem of pastOrder.items) {
            const p = pastItem.product;
            if (!p) continue;
            if (p.slug) {
              ownedSlugPaidMap.set(p.slug, Math.max(ownedSlugPaidMap.get(p.slug) ?? 0, Number(pastItem.price || 0)));
            }
            if (p.type === ProductType.COMBO && Array.isArray(p.bundleItems)) {
              const parts = p.bundleItems as any[];
              if (parts.length > 0) {
                const paidTotal = Number(pastItem.price || 0);
                const catalogTotal = parts.reduce(
                  (sum, part) => sum + (pastSlugCatalogPrice.get(String(part?.slug || "").trim()) || 0),
                  0
                );
                for (const part of parts) {
                  const s = String(part?.slug || "").trim();
                  if (!s || ownedSlugPaidMap.has(s)) continue;
                  const partCatalog = pastSlugCatalogPrice.get(s) || 0;
                  const allocated = catalogTotal > 0 ? (partCatalog / catalogTotal) * paidTotal : paidTotal / parts.length;
                  ownedSlugPaidMap.set(s, Math.round(allocated * 100) / 100);
                }
              }
            }
          }
        }

        if (pastCourseEnrollments.length > 0) {
          const enrolledByCourseId = new Map<string, number>();
          for (const enr of pastCourseEnrollments) {
            if (enr.courseId) {
              enrolledByCourseId.set(
                enr.courseId,
                Math.max(enrolledByCourseId.get(enr.courseId) ?? 0, Number(enr.pricePaid || 0))
              );
            }
          }
          const courseProducts = await tx.product.findMany({
            where: {
              type: ProductType.COURSE,
              isActive: true,
              courseId: { in: Array.from(enrolledByCourseId.keys()) },
            },
            select: { slug: true, price: true, courseId: true },
          });
          for (const cp of courseProducts) {
            if (cp.slug && !ownedSlugPaidMap.has(cp.slug)) {
              const paid = cp.courseId ? (enrolledByCourseId.get(cp.courseId) ?? 0) : 0;
              ownedSlugPaidMap.set(cp.slug, paid > 0 ? paid : Number(cp.price || 0));
            }
          }
        }
      }

      // 1. Calculate subtotal, verify stock, and determine whether any physical item is present
      let subtotal = 0;
      let hasPhysicalItems = false;
      const orderItems: { productId: string; quantity: number; price: number }[] = [];
      const taxLineMeta: { lineTotal: number; product: any; activeBundleItems: any[] }[] = [];
      const fetchedProducts: any[] = [];
      const bookTitles: Record<string, string> = {};
      const bookImageUrls: Record<string, string> = {};

      // Aggregate duplicate product lines before checking isActive / stock / max quantity
      const aggregatedItemsMap = new Map<string, number>();
      for (const rawItem of data.items) {
        const pid = (rawItem.productId || rawItem.bookId) as string;
        const qty = Math.floor(Number(rawItem.quantity));
        if (!pid || !Number.isFinite(qty) || qty < 1) {
          throw new AppError("Invalid order item or quantity.", 400);
        }
        const nextQty = (aggregatedItemsMap.get(pid) ?? 0) + qty;
        if (nextQty > 50) {
          throw new AppError("Maximum quantity per item is 50.", 400);
        }
        aggregatedItemsMap.set(pid, nextQty);
      }

      for (const [pid, qty] of aggregatedItemsMap.entries()) {
        const item = { productId: pid, quantity: qty };
        const product = await tx.product.findUnique({ where: { id: pid } });
        if (!product || !product.isActive) throw new AppError(`Product not found: ${pid}`, 404);
        if (product.format !== ProductFormat.DIGITAL && product.stock < item.quantity) {
          throw new AppError(`Out of stock: ${product.title}`, 400);
        }

        const bundleList = Array.isArray(product.bundleItems) ? (product.bundleItems as any[]) : [];
        const isComboUpgrade =
          resolvedUserId &&
          product.type === ProductType.COMBO &&
          bundleList.length > 0 &&
          bundleList.some((b) => ownedSlugPaidMap.has(String(b?.slug || "").trim()));

        const remainingBundleItems = isComboUpgrade
          ? bundleList.filter((b) => !ownedSlugPaidMap.has(String(b?.slug || "").trim()))
          : bundleList;

        if (isComboUpgrade && remainingBundleItems.length === 0) {
          throw new AppError(`You already own every item in ${product.title}.`, 400);
        }

        const itemIsPhysical =
          product.type === ProductType.COMBO && bundleList.length > 0
            ? (isComboUpgrade && remainingBundleItems.length > 0
                ? remainingBundleItems.some((b) => String(b?.format || "").toUpperCase() === "PHYSICAL")
                : bundleList.some((b) => String(b?.format || "").toUpperCase() === "PHYSICAL"))
            : product.format === ProductFormat.PHYSICAL || product.format === ProductFormat.HYBRID;

        if (itemIsPhysical) {
          hasPhysicalItems = true;
        }

        fetchedProducts.push(product);
        bookTitles[pid] = product.title;
        bookImageUrls[pid] = product.imageUrl || "";

        // Apply country-specific pricing from DB; fall back to conversion if not set
        let itemPrice = product.price;
        if (country === "US") {
          itemPrice = product.priceUS != null
            ? product.priceUS
            : Math.round((product.price / 83) * 100) / 100;
        } else if (country === "UK" || country === "GB") {
          itemPrice = product.priceUK != null
            ? product.priceUK
            : Math.round((product.price / 105) * 100) / 100;
        }

        // Apply pay-the-difference credit for bundle upgrades when upgrading in INR
        if (isComboUpgrade && remainingBundleItems.length > 0 && !isInternational) {
          const ownedCredit = bundleList.reduce((sum, b) => {
            const s = String(b?.slug || "").trim();
            return sum + (ownedSlugPaidMap.get(s) ?? 0);
          }, 0);
          if (ownedCredit > 0) {
            itemPrice = Math.max(0, Math.round((itemPrice - ownedCredit) * 100) / 100);
          }
        }

        subtotal += itemPrice * item.quantity;
        orderItems.push({
          productId: pid,
          quantity: item.quantity,
          price: itemPrice,
        });
        taxLineMeta.push({
          lineTotal: itemPrice * item.quantity,
          product,
          activeBundleItems: remainingBundleItems,
        });
      }

      if (!hasPhysicalItems && data.paymentMethod === PaymentMethod.COD) {
        throw new AppError("Cash on Delivery is only available for physical products.", 400);
      }

      if (hasPhysicalItems && !isInternational) {
        if (
          !data.shippingAddress?.trim() ||
          !data.city?.trim() ||
          !data.state?.trim() ||
          !data.pincode?.trim()
        ) {
          throw new AppError(
            "Shipping address, city, state, and pincode are required for physical products.",
            400
          );
        }
      }

      // 2. Handle Discount
      let discountAmount = 0;
      let couponId = null;
      if (data.couponCode) {
        const { coupon, discountAmount: calculatedDiscount } = await this.validateCoupon(data.couponCode, subtotal);
        discountAmount = calculatedDiscount;
        couponId = coupon.id;

        // For COD, increment coupon immediately. For ONLINE, increment upon successful payment
        if (data.paymentMethod === PaymentMethod.COD) {
          await tx.discountCoupon.update({
            where: { id: coupon.id },
            data: { usedCount: { increment: 1 } }
          });
        }
      }

      // 3. Calculate GST and Total
      // GST Rates by Format (India domestic):
      // - Printed Books (BOOK, WORKBOOK, physical-only COMBO): 0% Exempt (HSN 4901)
      // - eBooks & PDFs (EBOOK): 18% GST (OIDAR / Service)
      // - Digital Courses (COURSE, digital-only COMBO): 18% GST (SAC 999293 / 999294)
      // - Hybrid COMBO: 0% on printed share, 18% inclusive on digital share
      let taxableSubtotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
      let taxableAmount = taxableSubtotal;
      let cgstAmount = 0;
      let sgstAmount = 0;
      let gstAmount = 0;
      let deliveryCharge = 0;
      let totalAmount = taxableSubtotal;

      const computeDomesticGst = async () => {
        const discountFactor = subtotal > 0 ? Math.max(0, (subtotal - discountAmount) / subtotal) : 1;

        // Gather component slugs for any hybrid combo items so we can weight by catalog price
        const comboComponentSlugs = new Set<string>();
        for (const meta of taxLineMeta) {
          if (meta.product.type === ProductType.COMBO && meta.activeBundleItems.length > 0) {
            const hasPhys = meta.activeBundleItems.some((b: any) => String(b?.format || "").toUpperCase() === "PHYSICAL");
            const hasDig = meta.activeBundleItems.some((b: any) => String(b?.format || "").toUpperCase() === "DIGITAL");
            if (hasPhys && hasDig) {
              for (const b of meta.activeBundleItems) {
                const s = String(b?.slug || "").trim();
                if (s) comboComponentSlugs.add(s);
              }
            }
          }
        }

        const slugPriceMap = new Map<string, number>();
        if (comboComponentSlugs.size > 0) {
          const componentProducts = await tx.product.findMany({
            where: { slug: { in: Array.from(comboComponentSlugs) } },
            select: { slug: true, price: true },
          });
          for (const cp of componentProducts) {
            if (cp.slug) {
              slugPriceMap.set(cp.slug, Number(cp.price || 0));
            }
          }
        }

        let accTaxable = 0;
        let accGst = 0;

        for (const meta of taxLineMeta) {
          const netLine = meta.lineTotal * discountFactor;
          const p = meta.product;
          let digitalShare = 0;

          if (p.type === ProductType.BOOK || p.type === ProductType.WORKBOOK) {
            digitalShare = 0;
          } else if (p.type === ProductType.EBOOK || p.type === ProductType.COURSE) {
            digitalShare = 1;
          } else if (p.type === ProductType.COMBO && meta.activeBundleItems.length > 0) {
            const physItems = meta.activeBundleItems.filter((b: any) => String(b?.format || "").toUpperCase() === "PHYSICAL");
            const digItems = meta.activeBundleItems.filter((b: any) => String(b?.format || "").toUpperCase() === "DIGITAL");
            if (digItems.length === 0) {
              digitalShare = 0;
            } else if (physItems.length === 0) {
              digitalShare = 1;
            } else {
              const digValue = digItems.reduce((s: number, b: any) => s + (slugPriceMap.get(String(b?.slug || "").trim()) || 0), 0);
              const totalValue = meta.activeBundleItems.reduce((s: number, b: any) => s + (slugPriceMap.get(String(b?.slug || "").trim()) || 0), 0);
              digitalShare = totalValue > 0 ? digValue / totalValue : digItems.length / meta.activeBundleItems.length;
            }
          } else {
            digitalShare = p.format === ProductFormat.DIGITAL ? 1 : 0;
          }

          const exemptPart = netLine * (1 - digitalShare);
          const digitalPart = netLine * digitalShare;
          const digitalTaxable = digitalPart > 0 ? digitalPart / (1 + DIGITAL_GST_RATE) : 0;
          const digitalGst = digitalPart - digitalTaxable;

          accTaxable += exemptPart + digitalTaxable;
          accGst += digitalGst;
        }

        taxableAmount = Math.round(accTaxable * 100) / 100;
        gstAmount = Math.round(accGst * 100) / 100;
        cgstAmount = Math.round((gstAmount / 2) * 100) / 100;
        sgstAmount = Math.round((gstAmount - cgstAmount) * 100) / 100;
      };

      // Determine delivery charge from physical products' DB settings
      const firstPhysicalProduct = fetchedProducts.find(
        (p) => p.format === ProductFormat.PHYSICAL || p.format === ProductFormat.HYBRID
      );

      if (!hasPhysicalItems) {
        deliveryCharge = 0;
        await computeDomesticGst();
        totalAmount = taxableSubtotal;
      } else if (country === "IN") {
        const baseShipping = subtotal >= 599 ? 0 : (firstPhysicalProduct?.shippingIN ?? 0);
        if (data.paymentMethod === PaymentMethod.COD) {
          const codSurcharge = firstPhysicalProduct?.codChargeIN ?? 40;
          deliveryCharge = baseShipping + codSurcharge;
        } else {
          deliveryCharge = baseShipping;
        }
        await computeDomesticGst();
        totalAmount = taxableSubtotal + deliveryCharge;
      } else if (country === "US") {
        deliveryCharge = firstPhysicalProduct?.shippingUS ?? 0;
        totalAmount = taxableSubtotal + deliveryCharge;
      } else if (country === "UK" || country === "GB") {
        deliveryCharge = firstPhysicalProduct?.shippingUK ?? 0;
        totalAmount = taxableSubtotal + deliveryCharge;
      } else {
        deliveryCharge = firstPhysicalProduct?.shippingUS ?? 0;
        totalAmount = taxableSubtotal + deliveryCharge;
      }

      let hasCourseAddon = false;
      if (data.comments) {
        try {
          const parsed = typeof data.comments === 'string' ? JSON.parse(data.comments) : data.comments;
          if (parsed && typeof parsed === 'object' && (parsed.addonCourse || parsed.courseAddon)) {
            hasCourseAddon = true;
          }
        } catch (e) {
          // ignore
        }
      }

      if (hasCourseAddon && data.paymentMethod === PaymentMethod.ONLINE && resolvedCurrency === "INR") {
        totalAmount += 299;
        if (country === "IN" || !hasPhysicalItems) {
          const addonTaxable = 299 / (1 + DIGITAL_GST_RATE);
          const addonGst = 299 - addonTaxable;
          taxableAmount = Math.round((taxableAmount + addonTaxable) * 100) / 100;
          gstAmount = Math.round((gstAmount + addonGst) * 100) / 100;
          cgstAmount = Math.round((gstAmount / 2) * 100) / 100;
          sgstAmount = Math.round((gstAmount - cgstAmount) * 100) / 100;
        }
      }

      totalAmount = Math.max(0, Math.round(totalAmount * 100) / 100);

      // 4. Create payment gateway order — Razorpay for India, PayPal for US/UK
      let razorpayOrderId: string | null = null;
      let paypalOrderId: string | null = null;

      if (data.paymentMethod === PaymentMethod.ONLINE) {
        const isInternational = country === "US" || country === "UK" || country === "GB";

        if (isInternational) {
          // ── PayPal order (US / UK) ────────────────────────────────────────────
          // Amount must be a string with exactly 2 decimal places per PayPal spec
          const amountStr = (Math.round(totalAmount * 100) / 100).toFixed(2);
          const ordersController = getPaypalOrdersController();

          const countryCode = country === "UK" || country === "GB" ? "GB" : "US";
          const hasUpfrontShipping = Boolean(data.shippingAddress && data.shippingAddress.trim() && data.city && data.state && data.pincode);

          let payer: any = undefined;
          let shipping: any = undefined;

          if (data.guestName || data.guestEmail) {
            const nameParts = (data.guestName || "").trim().split(/\s+/);
            const givenName = nameParts[0] || undefined;
            const surname = nameParts.slice(1).join(" ") || undefined;
            payer = {
              emailAddress: data.guestEmail || undefined,
              name: givenName ? { givenName, surname } : undefined,
            };
          }

          if (hasUpfrontShipping) {
            let adminArea1 = (data.state || "").trim();
            const stateCodeMatch = adminArea1.match(/\(([^)]+)\)/);
            if (stateCodeMatch && stateCodeMatch[1]) {
              adminArea1 = stateCodeMatch[1];
            }

            shipping = {
              name: data.guestName ? { fullName: data.guestName } : undefined,
              address: {
                addressLine1: data.shippingAddress,
                adminArea2: data.city,
                adminArea1,
                postalCode: data.pincode,
                countryCode,
              },
            };
          }

          const ppResponse = await ordersController.createOrder({
            body: {
              intent: CheckoutPaymentIntent.Capture,
              payer,
              purchaseUnits: [{
                amount: {
                  currencyCode: resolvedCurrency, // "USD" or "GBP"
                  value: amountStr,
                },
                description: "Gigi — The Awkward Age (Book)",
                customId: orderId, // our internal Order UUID — used for webhook reconciliation
                shipping,
              }],
              applicationContext: {
                brandName: "Infano.Care",
                locale: countryCode === "GB" ? "en-GB" : "en-US",
                userAction: OrderApplicationContextUserAction.PayNow,
                shippingPreference: hasUpfrontShipping
                  ? OrderApplicationContextShippingPreference.SetProvidedAddress
                  : OrderApplicationContextShippingPreference.GetFromFile,
              },
            },
            prefer: "return=representation",
          });

          if (ppResponse.result?.id) {
            paypalOrderId = ppResponse.result.id;
          } else {
            logger.error({ ppResponse }, "[PAYPAL] createOrder returned no ID");
            throw new Error("Failed to create PayPal order — no order ID returned");
          }

        } else {
          // ── Razorpay order (India) ────────────────────────────────────────────
          const rpOrder = await razorpay.orders.create({
            amount: Math.round(totalAmount * 100),
            currency: resolvedCurrency,
            receipt: `rcpt_${Date.now()}`,
            notes: {
              product_type: "physical_book",
              hsn_code: "4901",
              rbi_purpose_code: "P0102",
              shipping_address: `${data.shippingAddress}, ${data.city}, ${data.state} - ${data.pincode}`,
              customer_phone: data.guestPhone || "",
              country: country,
            },
          });
          razorpayOrderId = rpOrder.id;
        }
      }

      // 5. Create Order record
      const orderNumber = formatOrderCode(orderId);
      const invoiceId = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${orderId.replace(/-/g, "").slice(-6).toUpperCase()}`;
      const order = await tx.order.create({
        data: {
          id: orderId,
          orderNumber,
          invoiceId,
          userId: resolvedUserId,
          guestEmail: data.guestEmail || (isInternational ? "pending_paypal@infano.care" : undefined),
          guestName: data.guestName || (isInternational ? "PayPal Customer" : undefined),
          guestPhone: data.guestPhone || (isInternational ? "" : undefined),
          country,
          currency: resolvedCurrency,
          subtotal,
          taxableAmount,
          cgstAmount,
          sgstAmount,
          gstAmount,
          deliveryCharge,
          discountAmount,
          totalAmount,
          paymentMethod: data.paymentMethod,
          hasPhysicalItems,
          shippingAddress: hasPhysicalItems ? (data.shippingAddress || (isInternational ? "Pending PayPal Checkout" : null)) : null,
          city: hasPhysicalItems ? (data.city || (isInternational ? "Pending" : null)) : null,
          state: hasPhysicalItems ? (data.state || (isInternational ? "Pending" : null)) : null,
          pincode: hasPhysicalItems ? (data.pincode || (isInternational ? "00000" : null)) : null,
          razorpayOrderId,
          paypalOrderId,
          couponId,
          orderStatus: OrderStatus.PLACED,
          gstNumber: data.gstNumber,
          comments: data.comments ? (typeof data.comments === "string" ? (() => { try { return JSON.parse(data.comments); } catch { return data.comments; } })() : data.comments) : undefined,
          items: {
            create: orderItems,
          },
        },
        include: {
          items: { include: { product: true } },
        }
      });

      // 6. Update User Profile if userId is present
      if (resolvedUserId) {
        const updateData: any = {
          profile: {
            upsert: {
              create: { displayName: data.guestName || "User" },
              update: { displayName: data.guestName },
            }
          }
        };

        if (data.guestEmail) {
          const emailExists = await tx.user.findFirst({
            where: {
              email: data.guestEmail,
              id: { not: resolvedUserId }
            }
          });
          if (!emailExists) {
            updateData.email = data.guestEmail;
          }
        }

        await tx.user.update({
          where: { id: resolvedUserId },
          data: updateData
        });
      }

      // 7. Manage Inventory atomically for COD (physical items only)
      if (data.paymentMethod === PaymentMethod.COD) {
        for (const item of orderItems) {
          const prod = fetchedProducts.find((p) => p.id === item.productId);
          if (prod && prod.format !== ProductFormat.DIGITAL) {
            const dec = await tx.product.updateMany({
              where: { id: item.productId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } }
            });
            if (dec.count !== 1) {
              throw new AppError(`Out of stock: ${prod.title}`, 400);
            }
          }
        }
      }

      return {
        ...order,
        currency: resolvedCurrency,
        razorpayKeyId: env.RAZORPAY_KEY_ID || "",
        paypalOrderId: order.paypalOrderId || null,
        paypalClientId: env.PAYPAL_CLIENT_ID || "",
      };
    }, {
      timeout: 20000
    });

    const finalResult = result as any;
    if (finalResult.paymentMethod === PaymentMethod.COD && (finalResult.guestEmail || finalResult.guestPhone)) {
      this._sendPlacedEmail(finalResult);
    }

    return result;
  }

  static async completeOrder(razorpayOrderId: string, razorpayPaymentId?: string, razorpaySignature?: string) {
    const order = await prisma.order.findUnique({
      where: { razorpayOrderId },
      include: { items: { include: { product: true } } }
    });
    if (!order) {
      return null;
    }

    if (order.paymentStatus === PaymentStatus.COMPLETED) {
      return order; // already completed
    }

    // 1. Find or create user from guestPhone if userId is missing
    let userId = order.userId;
    if (!userId && order.guestPhone) {
      const normalized = normalizePhone(order.guestPhone);
      let user = await prisma.user.findUnique({ where: { phone: normalized } });
      if (!user) {
        user = await prisma.user.create({
          data: {
            phone: normalized,
            accountStatus: "PENDING_SETUP",
            onboardingStep: 1,
            role: "PARENT",
            profile: {
              create: {
                displayName: order.guestName || "Parent",
                totalPoints: 0,
              }
            }
          }
        });
      }
      userId = user.id;
    }

    // Atomically claim completion so concurrent verify + webhook retries cannot double-fulfill
    const claimed = await prisma.order.updateMany({
      where: {
        razorpayOrderId,
        paymentStatus: { not: PaymentStatus.COMPLETED },
      },
      data: {
        paymentStatus: PaymentStatus.COMPLETED,
        razorpayPaymentId,
        razorpaySignature,
        userId: userId || undefined,
      },
    });
    if (claimed.count !== 1) {
      return await prisma.order.findUnique({ where: { razorpayOrderId } });
    }
    const updatedOrder = await prisma.order.findUnique({ where: { razorpayOrderId } });

    // 2. Process Inventory and Coupon usage for successful Online payments
    if (order.paymentMethod === PaymentMethod.ONLINE) {
      for (const item of order.items) {
        if ((item as any).product?.format !== ProductFormat.DIGITAL) {
          const dec = await prisma.product.updateMany({
            where: { id: item.productId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } }
          });
          if (dec.count !== 1) {
            logger.warn({ orderId: order.id, productId: item.productId, qty: item.quantity }, "[INVENTORY] Paid order exceeded available stock");
          }
        }
      }

      if (order.couponId) {
        await prisma.$executeRaw`
          UPDATE "DiscountCoupon"
          SET "usedCount" = "usedCount" + 1
          WHERE "id" = ${order.couponId}
            AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")
        `;
      }
    }

    // Auto-enroll in Course if any ordered product (or combo) has a courseId, or legacy addon
    try {
      let hasCourseAddon = false;
      if (order.comments) {
        const parsed = typeof order.comments === 'string' ? JSON.parse(order.comments) : order.comments;
        if (parsed && typeof parsed === 'object' && (parsed.addonCourse || parsed.courseAddon)) {
          hasCourseAddon = true;
        }
      }

      const courseIdsToEnroll = new Set<string>();
      for (const item of order.items) {
        const prod = (item as any).product;
        if (prod?.courseId) {
          courseIdsToEnroll.add(prod.courseId);
        }
      }

      if (hasCourseAddon && courseIdsToEnroll.size === 0) {
        const fallbackCourse = await prisma.course.findFirst({
          where: {
            OR: [
              { id: 'hernext-foundation' },
              { title: { contains: 'HerNext', mode: 'insensitive' } },
              { title: { contains: 'Girlhood', mode: 'insensitive' } }
            ]
          }
        }) || await prisma.course.findFirst();
        if (fallbackCourse) courseIdsToEnroll.add(fallbackCourse.id);
      }

      if (userId && courseIdsToEnroll.size > 0) {
        for (const cId of courseIdsToEnroll) {
          const course = await prisma.course.findUnique({ where: { id: cId } });
          if (course) {
            await prisma.courseEnrollment.upsert({
              where: {
                userId_courseId: {
                  userId,
                  courseId: course.id
                }
              },
              create: {
                userId,
                courseId: course.id,
                status: 'ACTIVE',
                razorpayOrderId: razorpayOrderId || undefined,
                razorpayPaymentId: razorpayPaymentId || undefined,
                pricePaid: order.totalAmount,
                currency: order.currency || 'INR'
              },
              update: {
                status: 'ACTIVE'
              }
            });
          }
        }
      }
    } catch (e) {
      logger.error({ e, orderId: order.id }, '[COURSE_ENROLL] Failed to auto-enroll course');
    }

    if (order.guestEmail || order.guestPhone) {
      this._sendPlacedEmail({ ...order, paymentStatus: PaymentStatus.COMPLETED });
    }

    return updatedOrder;
  }

  static async verifyPayment(data: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = data;

    if (!env.RAZORPAY_KEY_SECRET) {
      throw new AppError("Payment verification is temporarily unavailable: missing gateway configuration.", 500);
    }

    const body = razorpayOrderId + "|" + razorpayPaymentId;
    const expectedSignature = crypto
      .createHmac("sha256", env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest("hex");

    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    const actualBuf = Buffer.from(String(razorpaySignature || ""), "utf8");
    const isValid = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (isValid) {
      return await this.completeOrder(razorpayOrderId, razorpayPaymentId, razorpaySignature);
    }
    throw new AppError("Payment verification failed: Invalid signature", 400);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PayPal Methods (US / UK orders)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Process Direct Credit/Debit Card Payment via PayPal REST API v2
   * Completely bypasses frontend iframe / ACDC restrictions.
   */
  static async payWithCardDirect(data: {
    userId?: string;
    guestEmail: string;
    guestName: string;
    guestPhone?: string;
    shippingAddress: string;
    city: string;
    state: string;
    pincode: string;
    items: { productId?: string; bookId?: string; quantity: number }[];
    country: string;
    currency?: string;
    card: {
      number: string;
      expiry: string;
      cvv: string;
      name?: string;
    };
  }) {
    const { country, card } = data;
    const resolvedCountry = country === "UK" || country === "GB" ? "UK" : "US";
    const countryCode = resolvedCountry === "UK" ? "GB" : "US";
    const resolvedCurrency = data.currency || (resolvedCountry === "UK" ? "GBP" : "USD");

    // 1. Calculate subtotal & verify stock
    let subtotal = 0;
    const orderItems = [];
    for (const item of data.items) {
      const pid = (item.productId || item.bookId) as string;
      const product = await prisma.product.findUnique({ where: { id: pid } });
      if (!product) throw new AppError(`Product not found: ${pid}`, 404);
      if (product.format !== ProductFormat.DIGITAL && product.stock < item.quantity) {
        throw new AppError(`Out of stock: ${product.title}`, 400);
      }

      let itemPrice = product.price;
      if (resolvedCountry === "US") {
        itemPrice = product.priceUS != null
          ? product.priceUS
          : Math.round((product.price / 83) * 100) / 100;
      } else if (resolvedCountry === "UK") {
        itemPrice = product.priceUK != null
          ? product.priceUK
          : Math.round((product.price / 105) * 100) / 100;
      }

      subtotal += itemPrice * item.quantity;
      orderItems.push({
        productId: pid,
        quantity: item.quantity,
        price: itemPrice,
      });
    }

    const firstProduct = await prisma.product.findUnique({ where: { id: (data.items[0]?.productId || data.items[0]?.bookId || "") } });
    const deliveryCharge = resolvedCountry === "UK"
      ? (firstProduct?.shippingUK ?? 0)
      : (firstProduct?.shippingUS ?? 0);
    const totalAmount = subtotal + deliveryCharge;
    const amountStr = (Math.round(totalAmount * 100) / 100).toFixed(2);

    // Format Expiry date to YYYY-MM
    let cleanExpiry = card.expiry.trim();
    if (cleanExpiry.includes("/")) {
      const parts = cleanExpiry.split("/").map(s => s.trim());
      const m = parts[0] || "01";
      const y = parts[1] || "30";
      const fullYear = y.length === 2 ? `20${y}` : y;
      const fullMonth = m.padStart(2, "0");
      cleanExpiry = `${fullYear}-${fullMonth}`;
    }

    // Format State code (e.g., "California (CA)" -> "CA")
    let adminArea1 = (data.state || "").trim();
    const stateMatch = adminArea1.match(/\(([^)]+)\)/);
    if (stateMatch && stateMatch[1]) {
      adminArea1 = stateMatch[1];
    }

    const cleanCardNumber = card.number.replace(/\D/g, "");
    const cleanCvv = card.cvv.replace(/\D/g, "");

    // 2. Create pending order record in DB
    const orderId = uuidv4();
    const invoiceId = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${orderId.replace(/-/g, "").slice(-6).toUpperCase()}`;
    const order = await prisma.order.create({
      data: {
        id: orderId,
        invoiceId,
        userId: data.userId,
        guestEmail: data.guestEmail,
        guestName: data.guestName,
        guestPhone: data.guestPhone,
        country: resolvedCountry,
        currency: resolvedCurrency,
        subtotal,
        taxableAmount: subtotal,
        deliveryCharge,
        discountAmount: 0,
        totalAmount,
        paymentMethod: PaymentMethod.ONLINE,
        shippingAddress: data.shippingAddress,
        city: data.city,
        state: data.state,
        pincode: data.pincode,
        orderStatus: OrderStatus.PLACED,
        paymentStatus: PaymentStatus.PENDING,
        comments: {
          flow: "DIRECT_CARD_REST_API",
          gateway: "PAYPAL",
        },
        items: {
          create: orderItems,
        },
      },
      include: { items: { include: { product: true } } },
    });

    // 3. Call PayPal REST Orders API v2
    const accessToken = await getPaypalAccessToken();
    const paypalPayload = {
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: resolvedCurrency,
            value: amountStr,
          },
          description: "Gigi — The Awkward Age (Book)",
          custom_id: orderId,
          shipping: {
            name: { full_name: data.guestName },
            address: {
              address_line_1: data.shippingAddress,
              admin_area_2: data.city,
              admin_area_1: adminArea1,
              postal_code: data.pincode,
              country_code: countryCode,
            },
          },
        },
      ],
      payment_source: {
        card: {
          name: card.name || data.guestName,
          number: cleanCardNumber,
          expiry: cleanExpiry,
          security_code: cleanCvv,
          billing_address: {
            address_line_1: data.shippingAddress,
            admin_area_2: data.city,
            admin_area_1: adminArea1,
            postal_code: data.pincode,
            country_code: countryCode,
          },
        },
      },
    };

    logger.info({ orderId, country: resolvedCountry, amount: amountStr }, "[PAYPAL] Calling direct card payment");

    const response = await fetch(`${PAYPAL_API_BASE}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": `infano-card-${orderId}-${Date.now()}`,
      },
      body: JSON.stringify(paypalPayload),
    });

    const responseData: any = await response.json();

    if (!response.ok) {
      logger.error({ responseData, status: response.status }, "[PAYPAL] Direct card payment failed");
      await prisma.order.update({
        where: { id: orderId },
        data: { paymentStatus: PaymentStatus.FAILED },
      });

      const details = responseData.details?.[0];
      let userMsg = "Card payment was declined by the bank. Please verify card number, expiration date, and CVV.";
      if (details?.issue === "CARD_EXPIRED") {
        userMsg = "Card has expired. Please enter a valid expiration date.";
      } else if (details?.issue === "INVALID_SECURITY_CODE") {
        userMsg = "Security code (CVV) is invalid.";
      } else if (details?.issue === "PAYMENT_SOURCE_CANNOT_BE_USED" || details?.issue === "PAYMENT_SOURCE_DECLINED_BY_PROCESSOR") {
        userMsg = "Card was declined. Please try another card or use PayPal Wallet.";
      } else if (details?.description) {
        userMsg = details.description;
      } else if (responseData.message) {
        userMsg = responseData.message;
      }

      throw new AppError(userMsg, 400);
    }

    const paypalOrderId = responseData.id;
    const captureUnit = responseData.purchase_units?.[0]?.payments?.captures?.[0];
    const captureId = captureUnit?.id || null;
    const captureStatus = captureUnit?.status || responseData.status;

    await prisma.order.update({
      where: { id: orderId },
      data: { paypalOrderId },
    });

    if (captureStatus === "COMPLETED" || captureStatus === "PENDING") {
      return await this.completeOrderByPaypalOrderId(paypalOrderId, captureId, responseData);
    } else {
      return await prisma.order.findUnique({
        where: { id: orderId },
        include: { items: { include: { product: true } } },
      });
    }
  }

  /**
   * Captures an approved PayPal order.
   *
   * Safety guarantees:
   *  1. Already-completed orders are returned immediately (idempotent).
   *  2. Calls PayPal captureOrder to capture the authorized funds.
   *  3. Completes the DB order, adjusts inventory, logs success.
   */
  static async capturePaypalOrder(paypalOrderId: string) {
    // 1. Resolve the order
    const order = await prisma.order.findUnique({
      where: { paypalOrderId },
      include: { items: { include: { product: true } } },
    });
    if (!order) throw new AppError("Order not found", 404);

    // 2. Idempotency — already completed
    if (order.paymentStatus === PaymentStatus.COMPLETED) {
      logger.info({ paypalOrderId }, "[PAYPAL] capturePaypalOrder: already completed, returning early");
      return order;
    }

    try {
      // 3. Call PayPal capture API
      const ordersController = getPaypalOrdersController();
      const captureResponse = await ordersController.captureOrder({
        id: paypalOrderId,
        prefer: "return=representation",
      });

      const capture = captureResponse.result;
      const captureUnit = capture?.purchaseUnits?.[0]?.payments?.captures?.[0];
      const captureId: string | null = captureUnit?.id ?? capture?.id ?? null;
      const captureStatus: string | undefined = captureUnit?.status ?? capture?.status;

      logger.info(
        { paypalOrderId, captureId, captureStatus },
        "[PAYPAL] captureOrder API response"
      );

      // In PayPal (especially for international/multi-currency accounts like GBP),
      // statuses COMPLETED and PENDING indicate the payment was authorized and captured/held.
      const isSuccessfulStatus = captureStatus === "COMPLETED" || captureStatus === "PENDING";

      if (!isSuccessfulStatus) {
        // PayPal returned a non-success status — mark as failed
        await prisma.order.update({
          where: { paypalOrderId },
          data: { paymentStatus: PaymentStatus.FAILED },
        });
        throw new AppError(
          `PayPal payment was not successful (status: ${captureStatus ?? "unknown"})`,
          402
        );
      }

      // 4. Complete the order (inventory, coupon, email, save verified address from PayPal)
      return await this.completeOrderByPaypalOrderId(paypalOrderId, captureId, capture);

    } catch (err: any) {
      throw err;
    }
  }

  /**
   * Completes an Order identified by its PayPal order ID:
   * sets paymentStatus = COMPLETED, records captureId, decrements inventory,
   * increments coupon usage, extracts verified shipping & payer data from PayPal, and sends confirmation emails.
   *
   * This is the PayPal equivalent of completeOrder() (which is keyed by razorpayOrderId).
   */
  static async completeOrderByPaypalOrderId(
    paypalOrderId: string,
    captureId: string | null,
    paypalDetails?: any
  ) {
    const order = await prisma.order.findUnique({
      where: { paypalOrderId },
      include: { items: { include: { product: true } } },
    });
    if (!order) throw new AppError("Order not found for paypalOrderId: " + paypalOrderId, 404);

    // Guard: already completed (idempotent)
    if (order.paymentStatus === PaymentStatus.COMPLETED) {
      logger.info({ paypalOrderId }, "[PAYPAL] completeOrderByPaypalOrderId: order already completed");
      return order;
    }

    // Extract verified shipping and payer details from PayPal response
    const shipping = paypalDetails?.purchaseUnits?.[0]?.shipping || paypalDetails?.shipping;
    const payer = paypalDetails?.payer;
    const address = shipping?.address;

    const guestName =
      shipping?.name?.fullName ||
      (payer?.name?.givenName ? `${payer.name.givenName} ${payer.name.surname || ""}`.trim() : null) ||
      (order.guestName && !order.guestName.startsWith("PayPal Customer") ? order.guestName : "Customer");

    const guestEmail =
      payer?.emailAddress ||
      payer?.email_address ||
      (order.guestEmail && !order.guestEmail.includes("pending_paypal") ? order.guestEmail : null);

    let rawPhone =
      payer?.phone?.phoneNumber?.nationalNumber ||
      payer?.phone?.phone_number?.national_number ||
      payer?.phone?.national_number ||
      payer?.phones?.[0]?.phoneNumber?.nationalNumber ||
      payer?.phones?.[0]?.phone_number?.national_number ||
      shipping?.phone?.phoneNumber?.nationalNumber ||
      shipping?.phone?.phone_number?.national_number ||
      (typeof shipping?.phone === "string" ? shipping.phone : null) ||
      (typeof payer?.phone === "string" ? payer.phone : null) ||
      order.guestPhone ||
      null;

    const guestPhone = rawPhone ? String(rawPhone).trim() : null;

    let shippingAddress = order.shippingAddress;
    if (address?.addressLine1 || address?.address_line_1) {
      const line1 = address.addressLine1 || address.address_line_1;
      const line2 = address.addressLine2 || address.address_line_2;
      shippingAddress = [line1, line2].filter(Boolean).join(", ");
    }

    const city = address?.adminArea2 || address?.admin_area_2 || order.city;
    const state = address?.adminArea1 || address?.admin_area_1 || order.state;
    const pincode = address?.postalCode || address?.postal_code || order.pincode;
    
    // Validate that shipping country aligns with order region
    let country = order.country || "US";
    const rawCountryCode = (address?.countryCode || address?.country_code || "").toUpperCase();
    if (rawCountryCode) {
      const allowedCountryCodes = (order.country === "UK" || order.country === "GB") ? ["GB", "UK"] : [order.country || "US"];
      if (!allowedCountryCodes.includes(rawCountryCode)) {
        logger.warn(
          { paypalOrderId, rawCountryCode, orderCountry: order.country },
          "[PAYPAL] Shipping country mismatch: buyer selected an address outside the store region"
        );
      }
      country = rawCountryCode === "GB" ? "UK" : rawCountryCode;
    }

    // Resolve or sync user from guestPhone or guestEmail
    let userId = order.userId;
    if (!userId) {
      let existingUser = null;
      if (guestPhone) {
        try {
          const normalized = normalizePhone(guestPhone);
          existingUser = await prisma.user.findUnique({ where: { phone: normalized } });
        } catch {
          // ignore phone parse error
        }
      }
      if (!existingUser && guestEmail && !guestEmail.includes("pending_paypal")) {
        existingUser = await prisma.user.findFirst({ where: { email: guestEmail } });
      }

      if (existingUser) {
        userId = existingUser.id;
      } else if (guestEmail && !guestEmail.includes("pending_paypal")) {
        let cleanPhone: string | undefined = undefined;
        if (guestPhone) {
          try { cleanPhone = normalizePhone(guestPhone); } catch {}
        }
        try {
          const newUser = await prisma.user.create({
            data: {
              email: guestEmail,
              phone: cleanPhone,
              accountStatus: "PENDING_SETUP",
              onboardingStep: 1,
              role: "PARENT",
              profile: {
                create: {
                  displayName: guestName || "Parent",
                  totalPoints: 0,
                },
              },
            },
          });
          userId = newUser.id;
        } catch (createErr) {
          logger.error({ createErr, guestEmail }, "[PAYPAL] Could not create user for international order");
        }
      }
    }

    // Prepare comments with raw PayPal meta
    let updatedComments: any = order.comments;
    if (paypalDetails) {
      const existingComments = Array.isArray(order.comments)
        ? order.comments
        : (order.comments ? [order.comments] : []);
      updatedComments = [
        ...existingComments,
        {
          source: "PAYPAL_EXPRESS",
          capturedAt: new Date().toISOString(),
          payerId: payer?.payerId || payer?.payer_id,
          shipping: shipping || null,
          payer: payer || null,
        }
      ];
    }

    // Update order to COMPLETED with verified PayPal details
    const updatedOrder = await prisma.order.update({
      where: { paypalOrderId },
      data: {
        paymentStatus: PaymentStatus.COMPLETED,
        paypalCaptureId: captureId,
        userId: userId ?? undefined,
        guestName,
        guestEmail,
        guestPhone,
        shippingAddress,
        city,
        state,
        pincode,
        country,
        comments: updatedComments,
      },
      include: { items: { include: { product: true } } },
    });

    // Decrement physical product stock
    for (const item of order.items) {
      if ((item as any).product?.format !== ProductFormat.DIGITAL) {
        await prisma.product.update({
          where: { id: item.productId },
          data: { stock: { decrement: item.quantity } },
        }).catch((err) => {
          logger.error({ err, productId: item.productId }, "[PAYPAL] Failed to decrement stock");
        });
      }
    }

    // Increment coupon usage
    if (order.couponId) {
      await prisma.discountCoupon.update({
        where: { id: order.couponId },
        data: { usedCount: { increment: 1 } },
      }).catch((err) => {
        logger.error({ err, couponId: order.couponId }, "[PAYPAL] Failed to increment coupon usage");
      });
    }

    // Send confirmation notifications (non-blocking)
    if (order.guestEmail || order.guestPhone) {
      this._sendPlacedEmail({ ...updatedOrder, paymentStatus: PaymentStatus.COMPLETED } as any);
    }

    // Clean up only THIS user's uncaptured orphaned attempts (never delete other shoppers' pending guest orders)
    if (userId || (guestEmail && guestEmail !== "pending_paypal@infano.care")) {
      try {
        const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
        const orphanOr: any[] = [];
        if (userId) orphanOr.push({ userId });
        if (guestEmail && guestEmail !== "pending_paypal@infano.care") orphanOr.push({ guestEmail });

        const orphanCondition: any = {
          paymentStatus: PaymentStatus.PENDING,
          paypalCaptureId: null,
          paymentMethod: PaymentMethod.ONLINE,
          createdAt: { gte: twoHoursAgo },
          id: { not: order.id },
          OR: orphanOr,
        };

        await prisma.orderItem.deleteMany({ where: { order: orphanCondition } });
        await prisma.order.deleteMany({ where: orphanCondition });
      } catch (cleanErr) {
        logger.warn({ cleanErr }, "[PAYPAL] Orphan placeholder order cleanup skipped");
      }
    }

    logger.info(
      { orderId: order.id, paypalOrderId, captureId },
      "[PAYPAL] Order completed successfully"
    );

    return updatedOrder;
  }

  /**
   * Handles incoming PayPal webhooks.
   *
   * Supports:
   *  - PAYMENT.CAPTURE.COMPLETED  → complete the order
   *  - PAYMENT.CAPTURE.DENIED     → mark order FAILED
   *  - PAYMENT.CAPTURE.DECLINED   → mark order FAILED
   *
   * Always returns { received: true } so PayPal stops retrying.
   * Never throws — logs errors and returns 200 to PayPal.
   */
  static async handlePaypalWebhook(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ): Promise<{ received: boolean }> {
    // 1. Verify signature
    const isValid = await verifyPaypalWebhookSignature(rawBody, headers);
    if (!isValid) {
      throw new AppError("Invalid PayPal webhook signature", 401);
    }

    let event: any;
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      logger.error("[PAYPAL_WEBHOOK] Failed to parse event JSON");
      return { received: true }; // still 200 to PayPal
    }

    const eventType: string = event?.event_type ?? "";
    logger.info({ eventType, eventId: event?.id }, "[PAYPAL_WEBHOOK] Processing event");

    try {
      if (eventType === "PAYMENT.CAPTURE.COMPLETED" || eventType === "PAYMENT.CAPTURE.PENDING") {
        const captureId: string = event.resource?.id;
        // PayPal supplies our customId (internal order UUID) in the capture resource
        const customId: string | undefined = event.resource?.custom_id;
        // Also attempt resolution via supplementary paypal order ID
        const paypalOrderId: string | undefined =
          event.resource?.supplementary_data?.related_ids?.order_id;

        // Find the order (try by paypalOrderId first, fall back to our internal id)
        let dbOrder = paypalOrderId
          ? await prisma.order.findUnique({ where: { paypalOrderId } })
          : null;

        if (!dbOrder && customId) {
          dbOrder = await prisma.order.findUnique({ where: { id: customId } });
        }

        if (!dbOrder) {
          logger.warn(
            { paypalOrderId, customId, captureId },
            "[PAYPAL_WEBHOOK] PAYMENT.CAPTURE.COMPLETED — could not find matching order"
          );
          return { received: true };
        }

        if (dbOrder.paymentStatus !== PaymentStatus.COMPLETED) {
          await this.completeOrderByPaypalOrderId(dbOrder.paypalOrderId!, captureId);
          logger.info(
            { orderId: dbOrder.id, paypalOrderId: dbOrder.paypalOrderId, captureId },
            "[PAYPAL_WEBHOOK] Order completed via webhook"
          );
        } else {
          logger.info(
            { orderId: dbOrder.id },
            "[PAYPAL_WEBHOOK] PAYMENT.CAPTURE.COMPLETED — order already completed, ignoring"
          );
        }

      } else if (
        eventType === "PAYMENT.CAPTURE.DENIED" ||
        eventType === "PAYMENT.CAPTURE.DECLINED"
      ) {
        const paypalOrderId: string | undefined =
          event.resource?.supplementary_data?.related_ids?.order_id;
        const customId: string | undefined = event.resource?.custom_id;

        if (paypalOrderId) {
          await prisma.order.updateMany({
            where: {
              paypalOrderId,
              paymentStatus: { not: PaymentStatus.COMPLETED },
            },
            data: { paymentStatus: PaymentStatus.FAILED },
          });
          logger.info({ paypalOrderId, eventType }, "[PAYPAL_WEBHOOK] Order marked FAILED");
        } else if (customId) {
          await prisma.order.updateMany({
            where: {
              id: customId,
              paymentStatus: { not: PaymentStatus.COMPLETED },
            },
            data: { paymentStatus: PaymentStatus.FAILED },
          });
          logger.info({ customId, eventType }, "[PAYPAL_WEBHOOK] Order marked FAILED via customId");
        }

      } else {
        logger.info({ eventType }, "[PAYPAL_WEBHOOK] Unhandled event type — ignoring");
      }
    } catch (err) {
      // Log but do NOT rethrow — we always return 200 to PayPal to stop retries
      logger.error({ err, eventType }, "[PAYPAL_WEBHOOK] Error processing webhook event");
    }

    return { received: true };
  }

  static isValidTransition(current: OrderStatus, next: OrderStatus): boolean {

    const transitions: Record<OrderStatus, OrderStatus[]> = {
      [OrderStatus.PLACED]: [OrderStatus.PROCESSING, OrderStatus.ON_HOLD, OrderStatus.CANCELLED],
      [OrderStatus.PROCESSING]: [OrderStatus.SHIPPED, OrderStatus.ON_HOLD, OrderStatus.CANCELLED],
      [OrderStatus.ON_HOLD]: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
      [OrderStatus.SHIPPED]: [OrderStatus.OUT_FOR_DELIVERY, OrderStatus.DELIVERED, OrderStatus.CANCELLED],
      [OrderStatus.OUT_FOR_DELIVERY]: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
      [OrderStatus.DELIVERED]: [],
      [OrderStatus.CANCELLED]: [],
    };
    return transitions[current]?.includes(next) || false;
  }

  static async updateStatus(id: string, nextStatus: OrderStatus, awbNumber?: string) {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new Error("Order not found");

    if (!this.isValidTransition(order.orderStatus, nextStatus)) {
      throw new Error(`Invalid status transition from ${order.orderStatus} to ${nextStatus}`);
    }

    // If cancelled, restore stock only for physical items whose stock was actually deducted
    if (nextStatus === OrderStatus.CANCELLED) {
      const items = await prisma.orderItem.findMany({
        where: { orderId: id },
        include: { product: { select: { format: true } } },
      });
      const shouldRestoreStock =
        order.paymentMethod === PaymentMethod.COD || order.paymentStatus === PaymentStatus.COMPLETED;

      return await prisma.$transaction(async (tx) => {
        const transitioned = await tx.order.updateMany({
          where: { id, orderStatus: order.orderStatus },
          data: { orderStatus: nextStatus }
        });
        if (transitioned.count !== 1) {
          throw new AppError("Order status changed concurrently; please refresh and try again.", 409);
        }
        if (shouldRestoreStock) {
          for (const item of items) {
            if (item.product?.format !== ProductFormat.DIGITAL) {
              await tx.product.update({
                where: { id: item.productId },
                data: { stock: { increment: item.quantity } }
              });
            }
          }
        }
        return await tx.order.findUnique({ where: { id } });
      });
    } else {
      const updateData: any = { orderStatus: nextStatus };
      if (nextStatus === OrderStatus.SHIPPED && awbNumber?.trim()) {
        updateData.awbNumber = awbNumber.trim();
      }

      const updated = await prisma.order.update({
        where: { id },
        data: updateData,
        include: { items: { include: { product: true } } }
      });

      if (updated.guestEmail || updated.guestPhone) {
        if (nextStatus === OrderStatus.SHIPPED) {
          this._sendShippedEmail(updated);
        } else if (nextStatus === OrderStatus.OUT_FOR_DELIVERY) {
          this._sendOutForDeliveryNotification(updated);
        } else if (nextStatus === OrderStatus.DELIVERED) {
          this._sendDeliveredEmail(updated);
        }
      }
      return updated;
    }
  }

  static async handleWebhook(body: string, signature: string) {
    if (!env.RAZORPAY_WEBHOOK_SECRET) {
      throw new AppError("Razorpay webhook secret is not configured.", 500);
    }
    const expectedSignature = crypto
      .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
      .update(body)
      .digest("hex");

    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    const actualBuf = Buffer.from(String(signature || ""), "utf8");
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new AppError("Invalid webhook signature", 401);
    }

    const event = JSON.parse(body);

    if (event.event === "order.paid") {
      const { id: razorpayOrderId } = event.payload.order.entity;
      const paymentEntity = event.payload.payment.entity;
      const { id: razorpayPaymentId, amount: paidAmountPaise, currency: paidCurrency } = paymentEntity;

      const order = await prisma.order.findUnique({ where: { razorpayOrderId } });
      if (order) {
        const expectedPaise = Math.round(Number(order.totalAmount) * 100);
        const expectedCurrency = String(order.currency || "INR").toUpperCase();
        if (
          paidAmountPaise !== undefined &&
          (Number(paidAmountPaise) !== expectedPaise ||
            (paidCurrency && String(paidCurrency).toUpperCase() !== expectedCurrency))
        ) {
          logger.error(
            { orderId: order.id, razorpayOrderId, paidAmountPaise, expectedPaise, paidCurrency, expectedCurrency },
            "[RAZORPAY_WEBHOOK] Captured amount/currency mismatch; refusing auto-fulfillment"
          );
          return { received: true, mismatch: true };
        }
      }

      await this.completeOrder(razorpayOrderId, razorpayPaymentId);
    } else if (event.event === "payment.failed") {
      const { order_id: razorpayOrderId } = event.payload.payment.entity;

      await prisma.order.updateMany({
        where: {
          razorpayOrderId,
          paymentStatus: { not: PaymentStatus.COMPLETED },
        },
        data: { paymentStatus: PaymentStatus.FAILED },
      });
    }

    return { received: true };
  }

  static async getReceipt(userId: string, orderId: string) {
    return prisma.order.findFirst({
      where: { id: orderId, userId, OR: [{ paymentStatus: "COMPLETED" }, { paymentMethod: "COD" }] },
      select: {
        id: true, orderNumber: true, invoiceId: true, totalAmount: true, subtotal: true, deliveryCharge: true,
        currency: true, paymentMethod: true, hasPhysicalItems: true, createdAt: true,
        discountAmount: true, coupon: { select: { code: true } },
        items: { select: { productId: true, price: true, quantity: true, product: {
          select: { slug: true, title: true, type: true, format: true, imageUrl: true },
        } } },
      },
    });
  }

  static async getUserOrders(userId: string) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { phone: true, email: true }
      });
      const syncConditions: any[] = [];
      if (user?.phone) {
        try {
          const normalizedPhone = normalizePhone(user.phone);
          syncConditions.push({ guestPhone: normalizedPhone });
        } catch {}
      }
      if (user?.email) {
        syncConditions.push({ guestEmail: user.email });
      }

      if (syncConditions.length > 0) {
        await prisma.order.updateMany({
          where: {
            OR: syncConditions,
            userId: null,
          },
          data: {
            userId
          }
        });
      }
    } catch (syncErr) {
      logger.error({ err: syncErr, userId }, "Failed to sync guest orders in getUserOrders");
    }

    const orders = await prisma.order.findMany({
      where: { userId },
      include: {
        items: {
          include: {
            product: true
          }
        }
      },
      orderBy: { createdAt: "desc" }
    });

    return orders.map(order => {
      if (order.orderStatus === OrderStatus.ON_HOLD) {
        order.orderStatus = OrderStatus.PLACED;
      }
      return order;
    });
  }

  static async adminListCoupons() {
    return prisma.discountCoupon.findMany({
      orderBy: { createdAt: "desc" }
    });
  }

  static async adminCreateCoupon(data: any) {
    const coupon = await prisma.discountCoupon.create({
      data: {
        code: String(data.code || "").trim().toUpperCase(),
        type: data.type,
        value: Number(data.value),
        minOrderAmount: Math.max(0, Number(data.minOrderAmount ?? 0)),
        maxDiscount: data.maxDiscount ? Math.max(0, Number(data.maxDiscount)) : null,
        expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
        usageLimit: Math.max(1, Number(data.usageLimit ?? 100)),
        isActive: data.isActive ?? true,
      }
    });
    invalidateShopCache();
    return coupon;
  }

  static async adminUpdateCoupon(id: string, data: any) {
    const coupon = await prisma.discountCoupon.update({
      where: { id },
      data: {
        code: data.code !== undefined ? String(data.code).trim().toUpperCase() : undefined,
        type: data.type,
        value: data.value !== undefined ? Number(data.value) : undefined,
        minOrderAmount: data.minOrderAmount !== undefined ? Math.max(0, Number(data.minOrderAmount)) : undefined,
        maxDiscount: data.maxDiscount !== undefined ? (data.maxDiscount ? Math.max(0, Number(data.maxDiscount)) : null) : undefined,
        expiryDate: data.expiryDate !== undefined ? (data.expiryDate ? new Date(data.expiryDate) : null) : undefined,
        usageLimit: data.usageLimit !== undefined ? Math.max(1, Number(data.usageLimit)) : undefined,
        isActive: data.isActive !== undefined ? data.isActive : undefined,
      }
    });
    invalidateShopCache();
    return coupon;
  }

  static async adminDeleteCoupon(id: string) {
    const coupon = await prisma.discountCoupon.delete({
      where: { id }
    });
    invalidateShopCache();
    return coupon;
  }

  static async adminGetRazorpayTransactions(options: { skip?: number; count?: number; from?: number; to?: number }) {
    return razorpay.payments.all(options);
  }

  private static getCurrencySymbol(currency?: string | null, country?: string | null): string {
    const c = (country || "").toUpperCase();
    const curr = (currency || "").toUpperCase();
    if (curr === "USD" || c === "US") return "$";
    if (curr === "GBP" || c === "UK" || c === "GB") return "£";
    if (curr === "EUR" || c === "EU") return "€";
    if (curr === "CAD") return "CA$";
    if (curr === "AUD") return "A$";
    if (curr === "AED") return "AED ";
    return "₹";
  }

  static async sendOrderPlacedEmail(order: any) {
    return this._sendPlacedEmail(order);
  }

  private static readonly EMAIL_PRODUCT_IMAGE_MAP: Record<string, string> = {
    "girlhood-hernext-foundation": "/email-products/hernext-foundation.jpg",
    "the-awkward-age-ebook": "/email-products/the-awkward-age.jpg",
    "the-awkward-age-book": "/email-products/the-awkward-age.jpg",
    "my-body-my-bubble-ebook": "/email-products/my-body-my-bubble.jpg",
    "the-awkward-age-workbook": "/email-products/the-awkward-age-workbook.jpg",
    "complete-growth-bundle": "/email-products/complete-growth-bundle.jpg",
    "print-reader-bundle": "/email-products/print-reader-bundle.jpg",
    "digital-starter-bundle": "/email-products/digital-starter-bundle.jpg",
  };

  private static resolveEmailProductImage(product?: { slug?: string | null; imageUrl?: string | null }): string {
    const baseUrl = "https://infano.care";
    const mapped = product?.slug ? this.EMAIL_PRODUCT_IMAGE_MAP[product.slug] : undefined;
    const raw = mapped || product?.imageUrl || "";

    if (!raw) return `${baseUrl}/Page-1.png`;
    if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;

    const encodedPath = raw
      .replace(/^\/+/, "")
      .split("/")
      .map(encodeURIComponent)
      .join("/");

    return `${baseUrl}/${encodedPath}`;
  }

  private static getPlatformOrderUrl(orderId?: string | null, country?: string | null, currency?: string | null, track = false): string {
    const isUS = country === "US" || currency === "USD";
    const isUK = country === "UK" || country === "GB" || currency === "GBP";
    const prefix = isUS ? "https://infano.care/en-us" : isUK ? "https://infano.care/en-uk" : "https://infano.care";
    if (!orderId) return `${prefix}/dashboard/parent/orders`;
    return track
      ? `${prefix}/dashboard/parent/track/${encodeURIComponent(orderId)}`
      : `${prefix}/dashboard/parent/orders/${encodeURIComponent(orderId)}`;
  }

  private static getDelhiveryTrackingUrl(awbNumber?: string | null): string | null {
    const awb = awbNumber?.trim();
    if (!awb) return null;
    return `https://www.delhivery.com/track-v2/package/${encodeURIComponent(awb)}`;
  }

  private static async _sendPlacedEmail(order: any) {
    try {
      const orderDate = new Date(order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
      const hasPhysicalItems = order.hasPhysicalItems !== false;
      const address = hasPhysicalItems
        ? {
            name: order.guestName || "Customer",
            full_address: [order.shippingAddress, order.city, order.state]
              .filter(Boolean)
              .join(", ") + (order.pincode ? ` - ${order.pincode}` : ""),
          }
        : undefined;

      const sym = this.getCurrencySymbol(order.currency, order.country);

      const items = (order.items || []).map((i: any) => {
        const imageUrl = this.resolveEmailProductImage(i.product);
        const itemPrice = Number(i.price) || 0;
        const qty = Number(i.quantity) || 1;
        const itemTotal = itemPrice * qty;
        return {
          title: i.product?.title || "The Awkward Age",
          quantity: qty,
          unit_price: qty > 1 ? `${sym}${itemPrice}` : undefined,
          price: `${sym}${itemTotal}`,
          image_url: imageUrl,
        };
      });

      const trackOrderUrl = this.getPlatformOrderUrl(order.id, order.country, order.currency, hasPhysicalItems);
      const viewOrderUrl = this.getPlatformOrderUrl(order.id, order.country, order.currency, false);

      const deliveryChargeNum = Number(order.deliveryCharge) || 0;
      const discountAmountNum = Number(order.discountAmount) || 0;
      const isCOD = order.paymentMethod === 'COD';
      const paymentMethodDisplay = isCOD
        ? "Cash on Delivery"
        : order.paymentMethod === "ONLINE"
        ? (order.paypalOrderId || order.paypalCaptureId ? "PayPal (Online)" : "Online Payment")
        : (order.paymentMethod || "Online Payment");

      const productTitle = (order.items || []).map((i: any) => i.product?.title || "Infano Care Product").join(", ");
      const emailTo = order.guestEmail && !order.guestEmail.includes("pending_paypal") ? order.guestEmail : null;
      const hasDigitalItems = (order.items || []).some((i: any) => {
        const fmt = i.product?.format;
        const typ = i.product?.type;
        return fmt === "DIGITAL" || fmt === "HYBRID" || typ === "COURSE" || typ === "EBOOK";
      });

      await NotificationDispatcher.dispatch({
        type: "ORDER_PLACED",
        idempotencyKey: `order-placed:${order.id}`,
        recipient: {
          userId: order.userId || undefined,
          name: order.guestName || "Parent",
          email: emailTo,
          phone: order.guestPhone || null,
          country: order.country || null,
        },
        data: {
          parentName: order.guestName || "Parent",
          orderId: order.orderNumber || formatOrderCode(order.id) || order.id,
          orderDate,
          shippingAddress: address,
          paymentMethod: paymentMethodDisplay,
          orderItems: items,
          subtotal: `${sym}${order.subtotal}`,
          discount: discountAmountNum > 0 ? `${sym}${discountAmountNum}` : "",
          hasDiscount: discountAmountNum > 0,
          deliveryCharge: deliveryChargeNum > 0 ? `${sym}${deliveryChargeNum}` : "Free",
          hasDeliveryCharge: deliveryChargeNum > 0,
          isFreeDelivery: deliveryChargeNum === 0,
          total: `${sym}${order.totalAmount}`,
          trackOrderUrl,
          viewOrderUrl,
          productTitle,
          hasPhysicalItems,
          hasDigitalItems,
        },
      });
    } catch (err: any) {
      logger.error({ err, orderId: order.id }, "[NOTIF] Failed to dispatch Order Placed notifications");
    }
  }

  private static async _sendShippedEmail(order: any) {
    try {
      const address = {
        name: order.guestName || "Customer",
        full_address: `${order.shippingAddress}, ${order.city}, ${order.state} - ${order.pincode}`
      };

      const items = (order.items || []).map((i: any) => ({
        title: i.product?.title || "The Awkward Age",
        quantity: i.quantity,
        image_url: this.resolveEmailProductImage(i.product),
      }));

      const courierName = "Delhivery";
      const deliveryDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

      const awb = order.awbNumber?.trim();
      const hasAwb = Boolean(awb);
      const formattedOrderId = order.orderNumber || formatOrderCode(order.id) || order.id;
      const displayTrackingId = awb || formattedOrderId;
      const trackingUrl = this.getDelhiveryTrackingUrl(awb);
      const trackOrderUrl = this.getPlatformOrderUrl(order.id, order.country, order.currency, true);
      const emailTo = order.guestEmail && !order.guestEmail.includes("pending_paypal") ? order.guestEmail : null;

      await NotificationDispatcher.dispatch({
        type: "ORDER_SHIPPED",
        idempotencyKey: `order-shipped:${order.id}`,
        recipient: {
          userId: order.userId || undefined,
          name: order.guestName || "Parent",
          email: emailTo,
          phone: order.guestPhone || null,
          country: order.country || null,
        },
        data: {
          parentName: order.guestName || "Parent",
          orderId: formattedOrderId,
          courierName,
          trackingId: displayTrackingId,
          hasAwb,
          deliveryDate,
          shippingAddress: address,
          orderItems: items,
          trackOrderUrl,
          trackingUrl,
        },
      });
    } catch (err: any) {
      logger.error({ err, orderId: order.id }, "[NOTIF] Failed to dispatch Order Shipped notifications");
    }
  }

  private static async _sendOutForDeliveryNotification(order: any) {
    try {
      await NotificationDispatcher.dispatch({
        type: "ORDER_OUT_FOR_DELIVERY",
        idempotencyKey: `order-out-for-delivery:${order.id}`,
        recipient: {
          userId: order.userId || undefined,
          name: order.guestName || "Parent",
          phone: order.guestPhone || null,
          country: order.country || null,
        },
        data: {
          parentName: order.guestName || "Parent",
          orderId: order.orderNumber || formatOrderCode(order.id) || order.id,
        },
      });
    } catch (err: any) {
      logger.error({ err, orderId: order.id }, "[NOTIF] Failed to dispatch Out For Delivery notification");
    }
  }

  private static async _sendDeliveredEmail(order: any) {
    try {
      const items = (order.items || []).map((i: any) => ({
        title: i.product?.title || "The Awkward Age",
        quantity: i.quantity,
        image_url: this.resolveEmailProductImage(i.product),
      }));

      const deliveryDate = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      const emailTo = order.guestEmail && !order.guestEmail.includes("pending_paypal") ? order.guestEmail : null;

      await NotificationDispatcher.dispatch({
        type: "ORDER_DELIVERED",
        idempotencyKey: `order-delivered:${order.id}`,
        recipient: {
          userId: order.userId || undefined,
          name: order.guestName || "Parent",
          email: emailTo,
          phone: order.guestPhone || null,
          country: order.country || null,
        },
        data: {
          parentName: order.guestName || "Parent",
          orderId: order.orderNumber || formatOrderCode(order.id) || order.id,
          deliveryDate,
          orderItems: items,
          viewOrderUrl: this.getPlatformOrderUrl(order.id, order.country, order.currency, false),
          exploreUrl: "https://infano.care/explore",
        },
      });
    } catch (err: any) {
      logger.error({ err, orderId: order.id }, "[NOTIF] Failed to dispatch Order Delivered notifications");
    }
  }

  static async getRecentPurchases() {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const orders = await prisma.order.findMany({
      where: {
        isActive: true,
        orderStatus: { not: OrderStatus.CANCELLED },
        OR: [
          { paymentStatus: PaymentStatus.COMPLETED },
          { paymentMethod: PaymentMethod.COD }
        ],
        createdAt: {
          gte: startOfToday
        }
      },
      include: {
        user: {
          include: {
            profile: true
          }
        },
        items: {
          include: {
            product: true
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    const formattedOrders = orders
      .filter(o => o.items.some(item => item.product))
      .map(o => {
        let rawName = "Someone";
        if (o.guestName) {
          rawName = o.guestName;
        } else if (o.user?.profile?.displayName) {
          rawName = o.user.profile.displayName;
        } else if (o.user?.username) {
          rawName = o.user.username;
        }

        const firstName = rawName.trim().split(/\s+/)[0] || "Someone";
        const bookTitle = o.items[0]?.product?.title || "The Awkward Age";

        return {
          name: firstName,
          bookTitle,
          createdAt: o.createdAt
        };
      });

    const now = new Date();
    const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);

    const last2HoursPurchases = formattedOrders.filter(o => new Date(o.createdAt) >= twoHoursAgo);
    const olderTodayPurchases = formattedOrders.filter(o => new Date(o.createdAt) < twoHoursAgo);

    // Sort last2Hours: newest first
    last2HoursPurchases.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    // Sort olderToday: oldest to latest of current date
    olderTodayPurchases.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    return [...last2HoursPurchases, ...olderTodayPurchases];
  }
}

