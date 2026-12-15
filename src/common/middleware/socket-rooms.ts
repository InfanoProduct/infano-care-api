import { prisma } from "../../db/client.js";
import { logger } from "../../config/logger.js";

export function validRoomId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
}

export async function canJoinRoom(kind:"expert"|"friend"|"peer", id:unknown, actor:string) {
  if (!validRoomId(id) || !actor) return false;
  try {
    switch (kind) {
      case "expert":
        return Boolean(await prisma.expertChatSession.findFirst({
          where:{id,OR:[{userId:actor},{expertId:actor}]},select:{id:true},
        }));
      case "friend":
        return Boolean(await prisma.friendMatch.findFirst({
          where:{id,status:"MATCHED",OR:[{user:{userId:actor}},{target:{userId:actor}}]},select:{id:true},
        }));
      case "peer":
        return Boolean(await prisma.peerLineSession.findFirst({
          where:{id,OR:[{menteeId:actor},{mentorId:actor}]},select:{id:true},
        }));
    }
  } catch {
    logger.warn("Socket room authorization unavailable");
    return false;
  }
}
