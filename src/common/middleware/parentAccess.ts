import { createHash, randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { prisma } from "../../db/client.js";
import { redis } from "../../db/redis.js";
import { AppError } from "./errorHandler.js";

const grantKey = (sessionId: string) => `parent-access:${sessionId}`;
const revisionKey = (userId: string) => `parent-access-revision:${userId}`;

export async function revokeParentAccess(userId: string) {
  await redis.set(revisionKey(userId), randomUUID());
}

export async function clearParentAccess(sessionId: string) {
  await redis.del(grantKey(sessionId));
}

export async function getParentAccess(req: Request) {
  if (!req.userId) throw new AppError("Authentication required.", 401);
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { parentPin: true, pinAskMode: true },
  });
  if (!user) throw new AppError("Account not found.", 401);
  if (!user.parentPin) return { unlocked: true, pinRequired: false, remember: false };
  if (!req.authSessionId) throw new AppError("Refresh your session to continue.", 401);

  const token = req.get("x-parent-access");
  const remember = user.pinAskMode === "every_24h";
  const [grant, revision] = await Promise.all([
    token ? redis.get(grantKey(req.authSessionId)) : null,
    redis.get(revisionKey(req.userId)),
  ]);
  return {
    unlocked: Boolean(token && grant === JSON.stringify([req.userId, token, revision, remember])),
    pinRequired: true,
    remember,
  };
}

export async function grantParentAccess(req: Request, verify: () => Promise<unknown>) {
  if (!req.authSessionId || !req.userId) throw new AppError("Refresh your session to continue.", 401);
  const userId = req.userId;
  const [user, revision] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { pinAskMode: true } }),
    redis.get(revisionKey(userId)),
  ]);
  await verify();
  const remember = user?.pinAskMode === "every_24h";
  const token = randomUUID();
  await redis.multi().del("family-learner:"+req.authSessionId).setex(grantKey(req.authSessionId), remember ? 86400 : 1800,
    JSON.stringify([userId, token, revision, remember])).exec();
  const target = req.body?.deleteLearnerId;
  if (typeof target === "string" && target.length > 0 && target.length <= 128) {
    await redis.setex(deletionKey(req,token,target),60,"confirmed");
  }
  return { token, remember };
}

export const requireParentAccess: RequestHandler = async (req, res, next) => {
  try {
    if ((await getParentAccess(req)).unlocked) return next();
    res.status(403).json({ code: "PARENT_UNLOCK_REQUIRED", error: "Unlock Parent Space to continue." });
  } catch (error) {
    next(error);
  }
};

function deletionKey(req: Request, token: string, learnerId: string) {
  const digest = createHash("sha256").update(JSON.stringify([req.userId,req.authSessionId,token,learnerId])).digest("hex");
  return "confirm-delete:"+digest;
}

export const requireDeletionConfirmation: RequestHandler = async (req,res,next) => {
  const token = req.get("x-parent-access");
  const learnerId = req.params.learnerId;
  if (!token || !req.authSessionId || typeof learnerId !== "string" ||
      await redis.del(deletionKey(req,token,learnerId)) !== 1) {
    res.status(403).json({error:"Verify your parent PIN again to delete this learner."});
    return;
  }
  next();
};
