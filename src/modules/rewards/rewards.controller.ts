import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { RewardsService } from "./rewards.service.js";
import type { EventType } from "./types.js";

const eventSchema = z.object({
  childId: z.string().uuid().optional(),
  id: z.string().min(1).max(120).optional(),
  type: z.string().min(1),
  occurredAt: z.string().optional(),
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  payload: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
});

const purchaseSchema = z.object({
  childId: z.string().uuid().optional(),
  itemId: z.string().min(1),
});

const badgeShareSchema = z.object({
  childId: z.string().uuid().optional(),
  shared: z.boolean(),
});

const wishCreateSchema = z.object({
  childId: z.string().uuid().optional(),
  offeringKey: z.enum(["course", "ebook", "book", "wb", "bubble"]),
});

const wishUpdateSchema = z.object({
  childId: z.string().uuid().optional(),
  status: z.enum(["open", "fulfilled", "dismissed"]),
});

const avatarSchema = z.object({
  childId: z.string().uuid().optional(),
  look: z.record(z.unknown()),
});

const redeemGiftSchema = z.object({
  childId: z.string().uuid().optional(),
  code: z.string().min(3).max(64),
});

export class RewardsController {
  static async getCatalog(_req: Request, res: Response, next: NextFunction) {
    try {
      const catalog = await RewardsService.getCatalog();
      res.json(catalog);
    } catch (e) {
      next(e);
    }
  }

  static async getState(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const childId = typeof req.query.childId === "string" ? req.query.childId : undefined;
      const data = await RewardsService.getState(userId, childId, req.path === '/parent-state');
      res.json(data);
    } catch (e) {
      next(e);
    }
  }

  static async recordEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const body = eventSchema.parse(req.body);
      const data = await RewardsService.recordEvent(userId, {
        ...body,
        type: body.type as EventType,
      });
      res.status(201).json(data);
    } catch (e) {
      next(e);
    }
  }

  static async purchaseShopItem(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const body = purchaseSchema.parse(req.body);
      const data = await RewardsService.purchaseShopItem(userId, body.childId, body.itemId);
      res.status(201).json(data);
    } catch (e) {
      next(e);
    }
  }

  static async toggleBadgeShare(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const badgeId = req.params.badgeId as string;
      const body = badgeShareSchema.parse(req.body);
      const data = await RewardsService.toggleBadgeShare(userId, body.childId, badgeId, body.shared);
      res.json(data);
    } catch (e) {
      next(e);
    }
  }

  static async getWishes(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const childId = typeof req.query.childId === "string" ? req.query.childId : undefined;
      const data = await RewardsService.getWishes(userId, childId);
      res.json(data);
    } catch (e) {
      next(e);
    }
  }

  static async createWish(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const body = wishCreateSchema.parse(req.body);
      const wish = await RewardsService.createWish(userId, body.childId, body.offeringKey);
      res.status(201).json(wish);
    } catch (e) {
      next(e);
    }
  }

  static async updateWishStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const offeringKey = req.params.offeringKey as string;
      const body = wishUpdateSchema.parse(req.body);
      const wish = await RewardsService.updateWishStatus(userId, body.childId, offeringKey, body.status);
      res.json(wish);
    } catch (e) {
      next(e);
    }
  }

  static async updateAvatar(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const body = avatarSchema.parse(req.body);
      const updated = await RewardsService.updateAvatar(userId, body.childId, body.look);
      res.json(updated);
    } catch (e) {
      next(e);
    }
  }

  static async redeemGiftCode(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const body = redeemGiftSchema.parse(req.body);
      const result = await RewardsService.redeemGiftCode(userId, body.code, body.childId);
      res.json(result);
    } catch (e) {
      next(e);
    }
  }

  static async getFamilyCatalog(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const childId = typeof req.query.childId === "string" ? req.query.childId : undefined;
      const catalog = await RewardsService.getFamilyCatalog(userId, childId);
      res.json(catalog);
    } catch (e) {
      next(e);
    }
  }

  static async getGrowthReport(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const childId =
        (typeof req.params.learnerId === "string" ? req.params.learnerId : undefined) ||
        (typeof req.query.childId === "string" ? req.query.childId : undefined);
      const report = await RewardsService.getGrowthReport(userId, childId);
      res.json(report);
    } catch (e) {
      next(e);
    }
  }
}
