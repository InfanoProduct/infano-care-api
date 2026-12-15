import { parentReadingState } from "./reader-privacy.js";
import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { EbooksService } from "./ebooks.service.js";
import { AppError } from "../../common/middleware/errorHandler.js";

const MAX_STATE_BYTES = 512_000;

const saveStateSchema = z.object({
  learnerId: z.string().min(1),
  state: z.record(z.string(), z.unknown()),
});

const eventSchema = z.object({
  learnerId: z.string().min(1),
  type: z.enum(["badge_earned", "activity_completed", "chapter_completed", "book_completed"]),
  at: z.string().optional(),
  badge: z.string().max(64).optional(),
  title: z.string().max(120).optional(),
  activity: z.string().max(64).optional(),
  chapter: z.number().int().min(0).max(50).optional(),
});

export class EbooksController {
  static async getLibrary(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const learnerId = typeof req.query.learnerId === "string" ? req.query.learnerId : undefined;
      const data = await EbooksService.getLibrary(userId, learnerId);
      if (req.path === '/parent-library') {
        res.json({ ...data, ebooks: data.ebooks.map(({ state, ...book }) => ({
          ...book,
          badgesEarned: [],
          state: parentReadingState(state),
        })) });
        return;
      }
      res.json(data);
    } catch (e) {
      next(e);
    }
  }

  static async getState(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const bookSlug = req.params.bookSlug as string;
      const learnerId = typeof req.query.learnerId === "string" ? req.query.learnerId : "";
      if (!learnerId) {
        throw new AppError("learnerId query parameter is required", 400);
      }
      const data = await EbooksService.getReaderState(userId, bookSlug, learnerId);
      res.setHeader("Cache-Control", "no-store");
      res.json(data);
    } catch (e) {
      next(e);
    }
  }

  static async saveState(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const bookSlug = req.params.bookSlug as string;
      const rawSize = Buffer.byteLength(JSON.stringify(req.body ?? {}), "utf8");
      if (rawSize > MAX_STATE_BYTES) {
        throw new AppError("Reader state payload too large", 400);
      }
      const parsed = saveStateSchema.parse(req.body);
      const result = await EbooksService.saveReaderState(userId, bookSlug, parsed.learnerId, parsed.state);
      res.setHeader("Cache-Control", "no-store");
      res.json(result);
    } catch (e) {
      next(e);
    }
  }

  static async recordEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId as string;
      const bookSlug = req.params.bookSlug as string;
      const parsed = eventSchema.parse(req.body);
      const result = await EbooksService.recordEvent(userId, bookSlug, parsed.learnerId, {
        type: parsed.type,
        at: parsed.at || new Date().toISOString(),
        badge: parsed.badge,
        title: parsed.title,
        activity: parsed.activity,
        chapter: parsed.chapter,
      });
      res.json(result);
    } catch (e) {
      next(e);
    }
  }
}
