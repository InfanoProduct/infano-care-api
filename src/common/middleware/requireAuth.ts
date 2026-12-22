import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { AppError } from "./errorHandler.js";
import { env } from "../../config/env.js";

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return next(new AppError("Authentication required.", 401));
  }
  const token = header.slice(7);
  try {
    const payload: any = jwt.verify(token, env.JWT_ACCESS_SECRET);
    (req as any).userId        = payload.sub;
    req.authSessionId = typeof payload.sid === "string" ? payload.sid : undefined;
    (req as any).contentTier  = payload.contentTier;
    (req as any).accountStatus = payload.accountStatus;
    next();
  } catch {
    next(new AppError("Invalid or expired access token.", 401));
  }
}
