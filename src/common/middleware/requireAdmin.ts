import type { RequestHandler } from "express";
import { prisma } from "../../db/client.js";
import { AppError } from "./errorHandler.js";

export const requireAdmin: RequestHandler = async (req,_res,next) => {
  const id = req.userId ?? req.user?.id;
  if (!id) throw new AppError("Authentication required.",401);
  const actor = await prisma.user.findUnique({where:{id},select:{role:true,accountStatus:true}});
  if (actor?.role!=="ADMIN" || actor.accountStatus!=="ACTIVE") throw new AppError("Administrator access required.",403);
  next();
};
