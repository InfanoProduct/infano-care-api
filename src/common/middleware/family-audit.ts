import { createHmac } from "node:crypto";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";

type Purpose = "learner-content" | "parent-family" | "learner-unlock";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

function scopedReference(kind:"account"|"learner",value:unknown) {
  if (typeof value!=="string" || !uuid.test(value)) return undefined;
  return createHmac("sha256",process.env.FAMILY_AUDIT_KEY || env.JWT_ACCESS_SECRET)
    .update(JSON.stringify([kind,value])).digest("hex");
}

export function auditFamilyRequest(req:Request,res:Response,purpose:Purpose,learnerId?:unknown) {
  const actor = scopedReference("account",req.userId);
  const subject = scopedReference("learner",learnerId);
  res.once("finish",()=>{
    const status = res.statusCode;
    logger.info({
      auditEvent:"family-access",auditPurpose:purpose,
      actorReference:actor,subjectReference:subject,status,
      auditOutcome:status>=500?"error":status>=400 || res.locals.familyAccessDenied?"denied":"allowed",
    },"Family access decision");
  });
}
