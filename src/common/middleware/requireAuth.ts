import { redis } from "../../db/redis.js";
import type { Request, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { prisma } from "../../db/client.js";
import { AppError } from "./errorHandler.js";

export function bearerToken(req: Request) {
  const header = req.get("authorization");
  return header?.startsWith("Bearer ") ? header.slice(7) : undefined;
}

export async function verifyActiveAccount(token: string) {
  let identity: {sub?: string; id?: string; sid?: string; exp?: number};
  try {
    const decoded = jwt.verify(token,env.JWT_ACCESS_SECRET,{algorithms:["HS256"]});
    if (typeof decoded !== "object") throw new Error("Invalid token");
    identity = decoded;
  } catch { throw new AppError("Invalid or expired access token.",401); }
  const id = identity.sub ?? identity.id;
  if (typeof id !== "string" || !id || !identity.exp) throw new AppError("Invalid access token.",401);
  if (identity.sid && await redis.get("revoked-session:"+identity.sid)) throw new AppError("Session revoked.",401);
  const user = await prisma.user.findUnique({
    where:{id},select:{id:true,role:true,accountStatus:true,contentTier:true},
  });
  if (!user || user.accountStatus==="SUSPENDED" || user.accountStatus==="DELETED") {
    throw new AppError("Account unavailable.",401);
  }
  return {user, sid:typeof identity.sid==="string" ? identity.sid : undefined, expiresAt:identity.exp*1000};
}

export async function attachIdentity(req: Request, token: string) {
  const {user,sid} = await verifyActiveAccount(token);
  req.userId = user.id;
  req.user = {id:user.id};
  req.authSessionId = sid;
  Object.assign(req,{contentTier:user.contentTier,accountStatus:user.accountStatus,userRole:user.role});
}

export const requireAuth: RequestHandler = async (req,_res,next) => {
  const token = bearerToken(req);
  if (!token) throw new AppError("Authentication required.",401);
  await attachIdentity(req,token);
  next();
};
