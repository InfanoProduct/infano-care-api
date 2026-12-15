import { createHash, randomUUID } from "node:crypto";

export const version = "family-2026-12-14.1";
export const notices = {
  en: {
    service: "I agree to the service terms and use of my contact details for sign-in, account support and adult verification.",
    guardian: "I am the parent or lawful guardian of each learner I manage on this account.",
    child: "I allow Infano to use each learner’s nickname, age band, lesson and reading progress, activities and rewards to provide learning. I can withdraw in Parent Settings. Access will stop and deletion is a separate request.",
    whatsappOrders: "Send order updates by WhatsApp.",
    whatsappMarketing: "Send offers by WhatsApp.",
    emailMarketing: "Send offers by email."
  },
  hi: {
    service: "मैं सेवा की शर्तों और लॉगिन, सहायता और वयस्क सत्यापन के लिए अपने संपर्क विवरण के उपयोग से सहमत हूँ।",
    guardian: "मैं इस खाते के हर विद्यार्थी का माता-पिता या कानूनी अभिभावक हूँ।",
    child: "मैं सीखने की सुविधा के लिए हर विद्यार्थी के उपनाम, आयु वर्ग, पाठ और पठन की प्रगति, गतिविधियों और पुरस्कारों के उपयोग की अनुमति देती/देता हूँ। मैं अभिभावक सेटिंग में सहमति वापस ले सकती/सकता हूँ। इससे पहुँच बंद होगी। डेटा मिटाने का अनुरोध अलग है।",
    whatsappOrders: "ऑर्डर की जानकारी WhatsApp पर भेजें।",
    whatsappMarketing: "ऑफ़र WhatsApp पर भेजें।",
    emailMarketing: "ऑफ़र ईमेल पर भेजें।"
  }
};
export interface AdultProvider {
  name: string;
  verify(binding: string, proof: unknown): Promise<{binding:string; reference:string; verifiedAt:Date; expiresAt:Date} | null>;
}
const local: AdultProvider = {
  name: "local-test",
  async verify(binding, proof) {
    return proof === "simulate-pass" ? { binding, reference: randomUUID(), verifiedAt: new Date(), expiresAt: new Date(Date.now()+3600000) } : null;
  }
};
export function provider(address: string | undefined, env: NodeJS.ProcessEnv = process.env): AdultProvider | null {
  return env.FAMILY_VERIFICATION_PROVIDER === local.name &&
    ["development","test"].includes(env.NODE_ENV ?? "") &&
    ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(address ?? "") ? local : null;
}

type Account = {id:string; phone:string|null; email:string|null; role:string|null; parentConsent:boolean|null};
export function binding(user: Account) {
  return createHash("sha256").update(JSON.stringify([user.id,user.phone,user.email])).digest("hex");
}

export function evaluate(user: Account, record: {
  userId:string; binding:string; provider:string; verifiedAt:Date; expiresAt:Date;
  version:string|null; grantId:string|null; learnerIds:string[]
} | null, adapter: AdultProvider | null, learnerId?: string) {
  const verified = Boolean(adapter && record && record.provider === adapter.name &&
    record.userId === user.id && (user.phone || user.email) &&
    ["PARENT","GUARDIAN"].includes(user.role ?? "") && record.binding === binding(user) &&
    record.verifiedAt.getTime() <= Date.now() && record.expiresAt.getTime() > Date.now());
  const granted = Boolean(verified && record?.grantId && user.parentConsent && record.version === version &&
    (learnerId === undefined || record.learnerIds.includes(learnerId)));
  return { verified, granted };
}

export function validChoices(data: Record<string,unknown> | undefined) {
  return data?.version === version && (data.locale === "en" || data.locale === "hi") &&
    data.service === true && data.guardian === true && data.child === true &&
    Object.keys(notices.en).every(key => typeof data[key] === "boolean");
}
