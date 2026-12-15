import { auditFamilyRequest } from "../../common/middleware/family-audit.js";
import { randomUUID } from "node:crypto";
import { Router, type Request, type RequestHandler } from "express";
type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
import { prisma } from "../../db/client.js";
import { redis } from "../../db/redis.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { requireAuth } from "../../common/middleware/requireAuth.js";
import { getParentAccess, requireParentAccess, revokeParentAccess } from "../../common/middleware/parentAccess.js";
import { binding, evaluate, notices, provider, validChoices, version } from "./policy.js";

const select = { id:true, phone:true, email:true, role:true, parentPin:true, parentConsent:true,
  accountStatus:true, onboardingStep:true, onboardingCompletedAt:true, familyAuthority:true, isTestNumber:true } as const;

export async function account(req: Request, tx?: Transaction) {
  const query = {where:{id:req.userId!},select};
  const user = tx ? await tx.user.findUniqueOrThrow(query) : await prisma.user.findUniqueOrThrow(query);
  if (!["ACTIVE","PENDING_SETUP"].includes(user.accountStatus)) throw new AppError("Account unavailable.",403);
  const configuredAdapter = provider(req.headers.forwarded || req.headers["x-forwarded-for"] ? undefined : req.socket.remoteAddress);
  const adapter = configuredAdapter?.name === "local-test" && !user.isTestNumber ? null : configuredAdapter;
  const authority = user.familyAuthority;
  return { user, authority, adapter, ...evaluate(user, authority, adapter) };
}

export async function lockFamily(req: Request, tx: Transaction, requireGrant = true) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${req.userId} FOR UPDATE`;
  const state = await account(req,tx);
  if (requireGrant && !state.granted) throw new AppError("Family consent required.",403);
  return state;
}

const off = { whatsappWeeklySummary:false, whatsappLessonNudge:false, marketingOptIn:false,
  improveCourseOptIn:false, notifyOrderUpdates:false };

const router = Router();
router.use(requireAuth);
router.use((_req,res,next) => { res.set("Cache-Control","no-store"); next(); });
router.get("/status", async (req,res) => {
  const { verified, granted, adapter, user, authority } = await account(req);
  res.json({ verified, granted, mode:adapter?.name ?? "disabled", version, notices,
    hasParentPin:!!user.parentPin, expiresAt:verified ? authority?.expiresAt : null,
    canWithdraw:!!authority?.grantId });
});

router.post("/verify", requireParentAccess, async (req,res) => {
  const {user,adapter,verified} = await account(req);
  if (!adapter) throw new AppError("Adult verification unavailable.",503);
  if (!["PARENT","GUARDIAN"].includes(user.role ?? "") || !(user.phone || user.email))
    throw new AppError("A parent account is required.",403);
  if (verified) { res.json({verified}); return; }
  const result = await adapter.verify(binding(user),req.body?.proof);
  const reference = result?.reference ?? randomUUID();
  await prisma.$transaction(async tx => {
    const current = await lockFamily(req,tx,false);
    if (current.verified || current.adapter?.name !== adapter.name || binding(current.user) !== binding(user))
      throw new AppError("Reload verification.",409);
    await tx.familyConsentEvent.create({ data:{actorId:user.id, purpose:"adult-verification",
      action:result ? "verified":"failed", version, locale:req.body?.locale === "hi" ? "hi":"en",
      reference, notice:{method:adapter.name} } });
    if (!result) return;
    const data = {...result,provider:adapter.name,grantId:null,locale:null,version:null,learnerIds:[],choices:{}};
    await tx.familyAuthority.upsert({where:{userId:user.id},create:{userId:user.id,...data},update:data});
    await tx.user.update({where:{id:user.id},data:{...off,parentConsent:false}});
  });
  if (!result) throw new AppError("Verification failed.",403);
  res.json({verified:true});
});

export async function grantConsent(req: Request) {
  const data = req.body;
  if (!validChoices(data)) throw new AppError("Review all current choices.",400);
  const locale = data.locale as keyof typeof notices;
  const notice = notices[locale];
  return prisma.$transaction(async tx => {
    const { user, authority, verified, granted } = await lockFamily(req,tx,false);
    if (!verified || !authority) throw new AppError("Verify the adult first.",403);
    if (granted) return {success:true,onboardingStep:user.onboardingStep};
    const learnerIds = (await tx.learnerProfile.findMany({where:{parentId:user.id},select:{id:true}})).map(l=>l.id);
    const grantId = randomUUID();
    const choices = Object.fromEntries(Object.keys(notice).map(key => [key,Boolean(data[key])]));
    await tx.familyAuthority.update({where:{userId:user.id},data:{grantId,version,locale,learnerIds,choices}});
    await tx.familyConsentEvent.createMany({data:Object.keys(choices).flatMap(purpose =>
      (purpose === "child" && learnerIds.length ? learnerIds : [null]).map(learnerId => ({
        actorId:user.id, learnerId, purpose, action:choices[purpose] ? "grant":"decline",
        version,locale,reference:grantId,notice:{...notice,verification:authority.reference}
      })))});
    const onboardingStep = !learnerIds.length ? 2 : user.parentPin && user.onboardingCompletedAt ? 4 : 3;
    await tx.user.update({where:{id:user.id},data:{...off, notifyOrderUpdates:choices.whatsappOrders,
      parentConsent:true, privacyAcceptedAt:new Date(), termsAcceptedAt:new Date(), onboardingStep,
      ...(onboardingStep < 4 ? {accountStatus:"PENDING_SETUP",onboardingCompletedAt:null} : {})}});
    return {success:true,onboardingStep};
  });
}

const channels = ["whatsappOrders","whatsappMarketing","emailMarketing"] as const;
router.get("/preferences", requireParentAccess, async (req,res) => {
  const {authority,granted} = await account(req);
  if (!granted || !authority) throw new AppError("Family consent required.",403);
  const choices = authority.choices as Record<string,boolean>;
  res.json({version,choices:Object.fromEntries(channels.map(k=>[k,choices[k]]))});
});
router.patch("/preferences", requireParentAccess, async (req,res) => {
  const {channel,enabled,version:expected} = req.body ?? {};
  if (!channels.includes(channel) || typeof enabled !== "boolean" || expected !== version)
    throw new AppError("Invalid preference.",400);
  await prisma.$transaction(async tx=>{
    const {user,authority} = await lockFamily(req,tx);
    const a = authority!;
    const choices = a.choices as Record<string,boolean>;
    if (choices[channel] === enabled) return;
    await tx.familyAuthority.update({where:{userId:user.id},data:{choices:{...choices,[channel]:enabled}}});
    if (channel === "whatsappOrders")
      await tx.user.update({where:{id:user.id},data:{notifyOrderUpdates:enabled}});
    await tx.familyConsentEvent.create({data:{actorId:user.id,reference:a.grantId!,version,locale:"en",
      purpose:channel,action:enabled?"grant":"withdraw",notice:notices.en}});
  });
  res.json({success:true});
});

router.delete("/consent", requireParentAccess, async (req,res) => {
  await prisma.$transaction(async tx => {
    const {user,authority:a} = await lockFamily(req,tx,false);
    if (a?.grantId) {
      const choices = a.choices as Record<string,boolean>;
      await tx.familyConsentEvent.createMany({data:Object.keys(choices).filter(k=>choices[k]).map(purpose=>({
        actorId:user.id,reference:a.grantId!,version:a.version!,locale:a.locale!,purpose,action:"withdraw",
        notice:{learnerIds:a.learnerIds}
      }))});
      await tx.familyAuthority.update({where:{userId:user.id},data:{grantId:null,learnerIds:[],choices:{},expiresAt:new Date()}});
    }
    await tx.user.update({where:{id:user.id},data:{...off,parentConsent:false}});
  });
  await revokeParentAccess(req.userId!);
  res.json({success:true});
});

const sessionKey = (req:Request) => "family-learner:"+req.authSessionId;
async function session(req:Request, id:unknown) {
  const {user,authority,granted} = await account(req);
  if (user.accountStatus !== "ACTIVE" || !req.authSessionId || !user.parentPin || !granted || typeof id !== "string" ||
      !authority?.learnerIds.includes(id) ||
      !await prisma.learnerProfile.findFirst({where:{id,parentId:user.id},select:{id:true}}))
    throw new AppError("Learner access denied.",403);
  return JSON.stringify([user.id,authority.grantId,id]);
}

router.post("/enter", async (req,res) => {
  auditFamilyRequest(req,res,"learner-unlock",req.body?.learnerId);
  const value = await session(req,req.body?.learnerId);
  if (await redis.get(sessionKey(req)) !== value) {
    if (!(await getParentAccess(req)).unlocked) { res.locals.familyAccessDenied=true; res.json({needsPin:true}); return; }
    await redis.multi().del("parent-access:"+req.authSessionId).setex(sessionKey(req),1800,value).exec();
  }
  res.json({unlocked:true});
});

export const requireLearner: RequestHandler = async (req,res,next) => {
  const source = req.method === "GET" ? req.query : req.body;
  const id = req.params.learnerId ?? (req.baseUrl.includes("reward") ? source?.childId : source?.learnerId);
  auditFamilyRequest(req,res,"learner-content",id);
  res.set("Cache-Control","no-store");
  const value = await session(req,id);
  if (await redis.get(sessionKey(req)) !== value) {
    res.status(403).json({code:"LEARNER_LOCKED",error:"Unlock learner space."}); return;
  }
  next();
};
export const requireFamily: RequestHandler = async (req,res,next) => {
  const ids = [req.params.learnerId,req.query.learnerId,req.query.childId,req.body?.childId];
  auditFamilyRequest(req,res,"parent-family",ids.find(id=>id!==undefined));
  res.set("Cache-Control","no-store");
  const {granted,authority} = await account(req);
  if (req.path === "/gift-codes/redeem" && !authority?.learnerIds.length) throw new AppError("Set up a learner first.",403);
  if (!granted || ids.some(id=>id !== undefined && (typeof id !== "string" || !authority?.learnerIds.includes(id))))
    throw new AppError("Family consent required.",403);
  next();
};
export default router;
