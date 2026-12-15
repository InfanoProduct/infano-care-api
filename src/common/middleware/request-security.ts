import express from "express";
import type { RequestHandler } from "express";
import { env, isProd } from "../../config/env.js";
import { bodyLimit, createOriginPolicy, isHealthPath } from "../../config/request-policy.js";
import { AppError } from "./errorHandler.js";

export const allowedOrigin = createOriginPolicy(env.ALLOWED_ORIGINS,!isProd);
export const browserOriginGuard: RequestHandler = (req,_res,next) => {
  if (allowedOrigin(req.get("origin"))) return next();
  next(new AppError("Origin unavailable.",403));
};

export const httpTransportGuard: RequestHandler = (req,_res,next) => {
  if (!env.ENFORCE_HTTPS || req.secure || isHealthPath(req.path)) return next();
  next(new AppError("HTTPS required.",400));
};

const regularJson = express.json({limit:"128kb",inflate:false});
const bulkJson = express.json({limit:"2mb",inflate:false});

export const parseApiJson: RequestHandler = (req,res,next) =>
  (bodyLimit(req.path)==="2mb" ? bulkJson : regularJson)(req,res,next);
