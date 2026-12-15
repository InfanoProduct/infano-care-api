import type { Request, RequestHandler } from "express";
import { isProd } from "../../config/env.js";
import { AppError } from "./errorHandler.js";
import { attachIdentity, bearerToken } from "./requireAuth.js";
import { allowedOrigin } from "./request-security.js";

function requestToken(req: Request) {
  const token = bearerToken(req);
  if (token) return token;
  const cookieToken = req.get("cookie")?.match(/(?:^|;\s*)admin-token=([^;]+)/)?.[1];
  if (cookieToken && !["GET","HEAD","OPTIONS"].includes(req.method)) {
    const origin = req.get("origin");
    if ((isProd && !origin) || !allowedOrigin(origin)) {
      throw new AppError("Authenticated request origin required.",403);
    }
  }
  return cookieToken;
}

export const authenticate: RequestHandler = async (req,_res,next) => {
  const token = requestToken(req);
  if (!token) throw new AppError("Authentication required.",401);
  await attachIdentity(req,token);
  next();
};

export const optionalAuthenticate: RequestHandler = async (req,_res,next) => {
  const token = requestToken(req);
  if (token) {
    try { await attachIdentity(req,token); }
    catch (error) { if (!(error instanceof AppError) || error.statusCode !== 401) throw error; }
  }
  next();
};
