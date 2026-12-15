import { requireAuth } from "../../common/middleware/requireAuth.js";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { ShopController } from "./shop.controller.js";
import { validate } from "../../common/middleware/validate.js";
import { requireParentAccess } from "../../common/middleware/parentAccess.js";
import {
  createOrderSchema,
  payCardSchema,
  verifyPaymentSchema,
  paypalCaptureSchema,
} from "./shop.schema.js";

const router = Router();

// Rate limiter for order creations (20 attempts per IP per 15 minutes)
const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: "Too many order requests from this IP. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiter for coupon validations (30 checks per IP per 15 minutes)
const couponLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: "Too many coupon validation attempts. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

router.get("/products", ShopController.getProducts);
router.get("/products/:id", ShopController.getProduct);
router.get("/feed.xml", ShopController.getMerchantFeedXml);

/**
 * @openapi
 * /shop/books:
 *   get:
 *     summary: Get all active products (legacy alias)
 *     tags: [Shop]
 *     responses:
 *       200:
 *         description: List of products
 */
router.get("/books", ShopController.getProducts);

/**
 * @openapi
 * /shop/books/{id}:
 *   get:
 *     summary: Get product details (legacy alias)
 *     tags: [Shop]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Product details
 */
router.get("/books/:id", ShopController.getProduct);

/**
 * @openapi
 * /shop/recent-purchases:
 *   get:
 *     summary: Get recent book purchases
 *     tags: [Shop]
 *     responses:
 *       200:
 *         description: List of recent purchases
 */
router.get("/recent-purchases", ShopController.getRecentPurchases);


/**
 * @openapi
 * /shop/coupons/validate:
 *   post:
 *     summary: Validate a discount coupon
 *     tags: [Shop]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               code: { type: string }
 *               amount: { type: number }
 *     responses:
 *       200:
 *         description: Coupon valid
 *       400:
 *         description: Invalid coupon
 */
router.post("/coupons/validate", couponLimiter, ShopController.validateCoupon);

/**
 * @openapi
 * /shop/orders:
 *   post:
 *     summary: Create a new order
 *     tags: [Shop]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               userId: { type: string }
 *               guestEmail: { type: string }
 *               guestName: { type: string }
 *               guestPhone: { type: string }
 *               shippingAddress: { type: string }
 *               city: { type: string }
 *               state: { type: string }
 *               pincode: { type: string }
 *               paymentMethod: { type: string, enum: [ONLINE, COD] }
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     bookId: { type: string }
 *                     quantity: { type: number }
 *     responses:
 *       201:
 *         description: Order created
 */
router.post("/orders", (req,res,next) => req.get("authorization") ? requireAuth(req,res,next) : next(), orderLimiter, validate(createOrderSchema), ShopController.createOrder);
router.post("/orders/pay-card", orderLimiter, validate(payCardSchema), ShopController.payWithCard);

/**
 * @openapi
 * /shop/orders/verify:
 *   post:
 *     summary: Verify Razorpay payment
 *     tags: [Shop]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               razorpayOrderId: { type: string }
 *               razorpayPaymentId: { type: string }
 *               razorpaySignature: { type: string }
 *     responses:
 *       200:
 *         description: Payment verified
 */
router.post("/orders/verify", validate(verifyPaymentSchema), ShopController.verifyPayment);

/**
 * @openapi
 * /shop/orders/paypal-capture:
 *   post:
 *     summary: Capture an approved PayPal order (US/UK)
 *     tags: [Shop]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [paypalOrderId]
 *             properties:
 *               paypalOrderId: { type: string, description: "PayPal Order ID returned from createOrder" }
 *     responses:
 *       200:
 *         description: Payment captured and order completed
 *       402:
 *         description: PayPal capture was not successful
 *       404:
 *         description: Order not found
 *       409:
 *         description: Capture already in progress
 */
router.post("/orders/paypal-capture", (_req,res) => { res.status(503).json({error:"PayPal checkout is unavailable."}); });

/**
 * @openapi
 * /shop/webhook:
 *   post:
 *     summary: Razorpay Webhook
 *     tags: [Shop]
 *     responses:
 *       200:
 *         description: Webhook received
 */
router.post("/webhook", ShopController.webhook);

/**
 * @openapi
 * /shop/webhook/paypal:
 *   post:
 *     summary: PayPal Webhook (US/UK order events)
 *     tags: [Shop]
 *     description: |
 *       Receives PayPal PAYMENT.CAPTURE.COMPLETED / DENIED / DECLINED events.
 *       Raw body is required for signature verification — route is mounted with
 *       express.raw() middleware in app.ts before express.json().
 *     responses:
 *       200:
 *         description: Webhook received
 *       401:
 *         description: Invalid PayPal signature
 */
router.post("/webhook/paypal", (_req,res) => { res.status(503).json({error:"PayPal reconciliation is paused."}); });


// Admin Coupon Management Routes (Secure)
import { authenticate } from "../../common/middleware/auth.js";
import { requireAdmin } from "../../common/middleware/requireAdmin.js";

router.get("/orders/me", authenticate, requireParentAccess, ShopController.getUserOrders);
router.get("/orders/:orderId/receipt", authenticate, ShopController.getReceipt);

router.get("/admin/coupons", authenticate, requireAdmin, ShopController.adminListCoupons);
router.post("/admin/coupons", authenticate, requireAdmin, ShopController.adminCreateCoupon);
router.patch("/admin/coupons/:id", authenticate, requireAdmin, ShopController.adminUpdateCoupon);
router.delete("/admin/coupons/:id", authenticate, requireAdmin, ShopController.adminDeleteCoupon);

router.get("/admin/transactions", authenticate, requireAdmin, ShopController.adminGetRazorpayTransactions);

export default router;
