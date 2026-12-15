import {z} from "zod";
import { suppressionHash } from "./message-policy.js";
import { SupportService } from "./support.service.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { prisma } from "../../db/client.js";
import { normalizePhone } from "../../common/utils/phone.js";

const router = Router();
const digest = (value:string) => createHash("sha256").update(value).digest();


// Only the authenticated inbound mail or message relay posts here.
// The relay derives the contact from the provider-verified sender.
router.post("/opt-out",rateLimit({windowMs:60000,limit:60}),async (req,res)=>{
  const key = process.env.COMMUNICATIONS_RELAY_SECRET;
  const hashKey = process.env.COMMUNICATIONS_SUPPRESSION_SECRET;
  if (!key || key.length<32 || !hashKey || hashKey.length<32) {res.sendStatus(503);return;}
  const supplied = req.get("authorization") ?? "";
  if (!timingSafeEqual(digest(supplied),digest("Bearer "+key))) {res.sendStatus(401);return;}
  const {channel,contact,action} = req.body ?? {};
  if (typeof contact!=="string" || contact.length>254 ||
      !((channel==="WHATSAPP" && action==="STOP") || (channel==="EMAIL" && action==="UNSUBSCRIBE"))) {
    res.sendStatus(400);return;
  }
  const normalized = channel==="WHATSAPP" ? normalizePhone(contact.trim()) : contact.trim().toLowerCase();
  if (!(channel==="WHATSAPP" ? /^\+[1-9]\d{7,14}$/.test(normalized) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))) {
    res.sendStatus(400);return;
  }
  const contactHash = suppressionHash(channel,normalized,hashKey);
  await prisma.$transaction(async tx=>{
    await tx.channelSuppression.upsert({where:{channel_contactHash:{channel,contactHash}},
      update:{},create:{channel,contactHash}});
    if (channel==="WHATSAPP") {
      await tx.user.updateMany({where:{phone:normalized},data:{notifyOrderUpdates:false,
        whatsappWeeklySummary:false,whatsappLessonNudge:false}});
    }
  });
  res.sendStatus(204);
});
const complaintSchema = z.object({
  channel:z.enum(["EMAIL","WHATSAPP"]),
  messageId:z.string().min(1).max(256),
  contact:z.string().trim().min(1).max(254),
  category:z.enum(["GRIEVANCE_ORDER","GRIEVANCE_DATA","GRIEVANCE_SAFETY","GRIEVANCE_CONTENT"]),
  description:z.string().trim().min(5).max(5000),
});

router.post("/complaint",rateLimit({windowMs:60000,limit:60}),async (req,res)=>{
  const secret = process.env.COMMUNICATIONS_RELAY_SECRET;
  if (!secret || secret.length<32) {res.sendStatus(503);return;}
  if (!timingSafeEqual(digest(req.get("authorization") ?? ""),digest("Bearer "+secret))) {res.sendStatus(401);return;}
  const parsed = complaintSchema.safeParse(req.body);
  if (!parsed.success) {res.sendStatus(400);return;}
  const {channel,messageId,contact,category,description} = parsed.data;
  const intakeKey = createHash("sha256").update(JSON.stringify([channel,messageId])).digest("hex");
  const query = {where:{intakeKey},select:{ticketCode:true,status:true}} as const;
  const existing = await prisma.supportTicket.findUnique(query);
  if (existing) {res.json(existing);return;}
  try {
    const ticket = await SupportService.createTicket({
      source:channel==="EMAIL"?"EMAIL_RELAY":"MESSAGE_RELAY",category,description,
      subject:"Inbound "+channel.toLowerCase()+" request",intakeKey,
      customerEmail:channel==="EMAIL"?contact.toLowerCase():null,
      customerPhone:channel==="WHATSAPP"?normalizePhone(contact):null,
    });
    res.set("Cache-Control","no-store").status(201).json({ticketCode:ticket.ticketCode,status:ticket.status});
  } catch (error) {
    if ((error as {code?:string}).code!=="P2002") throw error;
    res.json(await prisma.supportTicket.findUniqueOrThrow(query));
  }
});
export default router;
