import type { RequestHandler } from "express";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";

export function safeguardingStaffIds() {
  return (process.env.SUPPORT_SAFEGUARDING_STAFF_IDS || "").split(",").map(id=>id.trim()).filter(Boolean);
}

export const requireSupportStaff: RequestHandler = async (req,res,next) => {
  const id = req.userId || req.user?.id;
  const actor = id ? await prisma.user.findUnique({where:{id},select:{id:true,role:true,accountStatus:true}}) : null;
  if (actor?.role !== "ADMIN" || actor.accountStatus !== "ACTIVE") throw new AppError("Support staff access required.",403);
  const restricted = req.query.queue === "safeguarding";
  const canSafeguard = safeguardingStaffIds().includes(actor.id);
  if (restricted && !canSafeguard) throw new AppError("Queue unavailable.",403);
  const ticketId = req.params.id;
  if (!canSafeguard && typeof ticketId === "string") {
    const ticket = await prisma.supportTicket.findFirst({
      where:{OR:[{id:ticketId},{ticketCode:ticketId}],requestType:{not:"SAFETY"}},select:{id:true},
    });
    if (!ticket) throw new AppError("Ticket not found.",404);
  }
  res.locals.supportActorId = actor.id;
  res.locals.supportRestricted = restricted;
  res.set("Cache-Control","no-store");
  next();
};
