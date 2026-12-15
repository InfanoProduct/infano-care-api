import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function trackingHash(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

export function issueTrackingKey() {
  const statusKey = randomBytes(24).toString("base64url");
  return {statusKey, trackingHash:trackingHash(statusKey)};
}

export function verifiesTrackingKey(key: string, stored: string | null) {
  if (!stored || !/^[a-f0-9]{64}$/.test(stored) || !/^[A-Za-z0-9_-]{32}$/.test(key)) return false;
  return timingSafeEqual(Buffer.from(stored,"hex"),Buffer.from(trackingHash(key),"hex"));
}

export function supportRequestType(category: string, source?: string) {
  if (source === "PARENT_CONCERN" || ["SAFETY_CONCERN","GRIEVANCE_SAFETY","SAFEGUARDING"].includes(category)) return "SAFETY";
  if (["GRIEVANCE_DATA","PRIVACY","DATA_REQUEST"].includes(category)) return "PRIVACY";
  if (["REFUND","DIGITAL_PRODUCT","PHYSICAL_PRODUCT"].includes(source ?? "") ||
      ["GRIEVANCE_ORDER","PAYMENT_INVOICE"].includes(category)) return "CONSUMER";
  return "GENERAL";
}

export function supportDeadlines(type: string, now = new Date()) {
  const hour = 3600000;
  const calendarMonth = new Date(now.getTime());
  const originalDay = now.getUTCDate();
  calendarMonth.setUTCDate(1);
  calendarMonth.setUTCMonth(now.getUTCMonth()+1);
  const lastDay = new Date(Date.UTC(calendarMonth.getUTCFullYear(),calendarMonth.getUTCMonth()+1,0)).getUTCDate();
  calendarMonth.setUTCDate(Math.min(lastDay,originalDay));
  return {
    acknowledgeDueAt:new Date(now.getTime() + (type==="SAFETY" ? 4 : 48)*hour),
    resolutionDueAt:type==="SAFETY" ? new Date(now.getTime()+24*hour) :
      type==="PRIVACY" ? new Date(now.getTime()+7*24*hour) : calendarMonth,
    outerDueAt:type==="PRIVACY" ? new Date(now.getTime()+90*24*hour) : null,
  };
}
