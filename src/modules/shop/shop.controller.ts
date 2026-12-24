import { Request, Response, NextFunction } from "express";
import { ShopService } from "./shop.service.js";
import { buildMerchantFeedXml } from "./merchant-feed.js";

export class ShopController {
  static async getProducts(_req: Request, res: Response, next: NextFunction) {
    try {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      const products = await ShopService.getProducts();
      res.status(200).json(products);
    } catch (error) {
      next(error);
    }
  }

  static async getProduct(req: Request, res: Response, next: NextFunction) {
    try {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      const product = await ShopService.getProduct(req.params.id as string);
      if (!product) return res.status(404).json({ message: "Product not found" });
      res.status(200).json(product);
    } catch (error) {
      next(error);
    }
  }

  static getBooks = ShopController.getProducts;
  static getBook = ShopController.getProduct;

  static async validateCoupon(req: Request, res: Response, next: NextFunction) {
    try {
      const { code, amount, items } = req.body ?? {};
      const computedAmount =
        typeof amount === "number" && Number.isFinite(amount)
          ? amount
          : Array.isArray(items)
            ? items.reduce(
                (sum: number, item: any) =>
                  sum + Number(item?.price || 0) * Number(item?.quantity || 1),
                0
              )
            : 0;
      const result = await ShopService.validateCoupon(String(code || ""), computedAmount);
      res.status(200).json(result);
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async createOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const authUserId = (req as any).userId || (req as any).user?.id;
      const safeBody = { ...req.body, userId: authUserId || undefined };
      const order = await ShopService.createOrder(safeBody);
      res.status(201).json(order);
    } catch (error: any) {
      console.error("[createOrder] Error:", error?.message, error?.statusCode, error?.error);
      console.error("[createOrder] Full error:", JSON.stringify(error, null, 2));
      res.status(error?.statusCode || 500).json({
        message: error?.message || "Order creation failed",
        details: error?.error?.description || error?.description || undefined,
      });
    }
  }

  static async payWithCard(_req: Request, res: Response, _next: NextFunction) {
    return res.status(410).json({
      message: "Direct card submission is disabled for PCI security. Please use PayPal or Razorpay hosted checkout.",
    });
  }

  static async verifyPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ShopService.verifyPayment(req.body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async webhook(req: Request, res: Response, next: NextFunction) {
    try {
      const signature = req.headers["x-razorpay-signature"] as string;
      if (!signature) {
        return res.status(400).json({ message: "Missing Razorpay signature" });
      }
      const rawPayload = Buffer.isBuffer((req as any).rawBody)
        ? (req as any).rawBody.toString("utf8")
        : JSON.stringify(req.body);
      const result = await ShopService.handleWebhook(rawPayload, signature);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async adminListCoupons(_req: Request, res: Response, next: NextFunction) {
    try {
      const coupons = await ShopService.adminListCoupons();
      res.status(200).json(coupons);
    } catch (error) {
      next(error);
    }
  }

  static async adminCreateCoupon(req: Request, res: Response, next: NextFunction) {
    try {
      const coupon = await ShopService.adminCreateCoupon(req.body);
      res.status(201).json(coupon);
    } catch (error) {
      next(error);
    }
  }

  static async adminUpdateCoupon(req: Request, res: Response, next: NextFunction) {
    try {
      const coupon = await ShopService.adminUpdateCoupon(req.params.id as string, req.body);
      res.status(200).json(coupon);
    } catch (error) {
      next(error);
    }
  }

  static async adminDeleteCoupon(req: Request, res: Response, next: NextFunction) {
    try {
      await ShopService.adminDeleteCoupon(req.params.id as string);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  static async getUserOrders(req: any, res: Response, next: NextFunction) {
    try {
      const userId = req.user.id;
      const orders = await ShopService.getUserOrders(userId);
      res.status(200).json(orders);
    } catch (error) {
      next(error);
    }
  }

  static async getReceipt(req: Request, res: Response, next: NextFunction) {
    try {
      const orderId = req.params.orderId;
      const receipt = typeof orderId === "string" ? await ShopService.getReceipt(req.userId!, orderId) : null;
      if (!receipt) {
        res.status(404).json({ error: "Order not found." });
        return;
      }
      res.set("Cache-Control", "no-store").json(receipt);
    } catch (error) { next(error); }
  }

  static async adminGetRazorpayTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const { from, to } = req.query;
      
      let allItems: any[] = [];
      let currentSkip = 0;
      let hasMore = true;

      while (hasMore) {
        const options: any = {
          skip: currentSkip,
          count: 100, // Fetch max allowed per request
        };
        if (from) options.from = Number(from);
        if (to) options.to = Number(to);

        const response = await ShopService.adminGetRazorpayTransactions(options);
        
        if (response && response.items) {
          allItems = allItems.concat(response.items);
          if (response.items.length < 100) {
            hasMore = false; // Last page reached
          } else {
            currentSkip += 100;
          }
        } else {
          hasMore = false;
        }
      }

      res.status(200).json({ items: allItems, count: allItems.length });
    } catch (error) {
      next(error);
    }
  }

  static async getRecentPurchases(_req: Request, res: Response, next: NextFunction) {
    try {
      const purchases = await ShopService.getRecentPurchases();
      res.status(200).json(purchases);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /shop/orders/paypal-capture
   * Called by the frontend after the PayPal user approves payment.
   * Captures the PayPal order and completes the DB order.
   */
  static async capturePaypalOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const { paypalOrderId } = req.body;
      if (!paypalOrderId || typeof paypalOrderId !== "string") {
        return res.status(400).json({ message: "paypalOrderId is required" });
      }
      const result = await ShopService.capturePaypalOrder(paypalOrderId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /shop/webhook/paypal
   * Receives PayPal webhook events.
   * Raw body is pre-captured in app.ts (before express.json()) and stored as req.rawBody.
   */
  static async paypalWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody: Buffer | undefined = (req as any).rawBody;
      if (!rawBody || rawBody.length === 0) {
        return res.status(400).json({ message: "Missing or empty request body" });
      }
      const result = await ShopService.handlePaypalWebhook(rawBody, req.headers);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /shop/feed.xml
   * Google Merchant Center RSS 2.0 XML product feed for all active products & offerings.
   */
  static async getMerchantFeedXml(req: Request, res: Response, next: NextFunction) {
    try {
      const siteUrl = (req.query.siteUrl as string) || process.env.FRONTEND_URL || "https://infano.care";
      const xml = await buildMerchantFeedXml(siteUrl);
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=1800");
      res.status(200).send(xml);
    } catch (error) {
      next(error);
    }
  }
}


