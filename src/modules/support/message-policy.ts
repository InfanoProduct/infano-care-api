import { createHmac } from "node:crypto";
import { binding, version } from "../family/policy.js";

type Recipient = Parameters<typeof binding>[0] & {
  accountStatus: string;
  notifyOrderUpdates: boolean;
  familyAuthority: {
    provider: string;
    binding: string;
    verifiedAt: Date;
    expiresAt: Date;
    version: string | null;
    grantId: string | null;
    choices: unknown;
  } | null;
};

export function suppressionHash(channel:string, contact:string, secret:string) {
  return createHmac("sha256",secret).update(JSON.stringify([channel,contact])).digest("hex");
}

export function maySendOrderWhatsApp(
  user:Recipient | null, approvedProvider:string | undefined, suppressed:boolean, now = new Date()
) {
  const authority = user?.familyAuthority;
  return Boolean(!suppressed && user?.phone && authority && approvedProvider &&
    approvedProvider !== "local-test" && authority.provider === approvedProvider &&
    ["PARENT","GUARDIAN"].includes(user.role ?? "") && user.accountStatus === "ACTIVE" &&
    user.notifyOrderUpdates && user.parentConsent && authority.grantId && authority.version === version &&
    authority.verifiedAt <= now && authority.expiresAt > now && authority.binding === binding(user) &&
    (authority.choices as {whatsappOrders?:boolean} | null)?.whatsappOrders === true);
}
