import crypto from "crypto";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { encryptNote, decryptNote } from "../../common/utils/encryption.js";
import { ensureParentPulseSurveySeeded } from "./survey.seed.js";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function generateResponseCode(): string {
  const yr = String(new Date().getFullYear()).slice(-2);
  const rand = crypto.randomInt(1000, 9999);
  return `PP-${yr}-${rand}`;
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class SurveyService {
  // ── Public Methods ────────────────────────────────────────────────────────

  static async getPublicSurvey(slug: string) {
    if (slug === "parent-pulse") {
      await ensureParentPulseSurveySeeded();
    }
    const survey = await prisma.survey.findFirst({
      where: { slug, isActive: true },
      select: {
        id: true,
        slug: true,
        title: true,
        subtitle: true,
        noticeVersion: true,
        config: true,
      },
    });
    if (!survey) throw new AppError("Survey not found or inactive.", 404);
    return survey;
  }

  static async startOrResumeResponse(
    slug: string,
    opts: { resumeToken?: string; channel?: string; linkCode?: string; deviceType?: string }
  ) {
    const survey = await this.getPublicSurvey(slug);

    // 1. Attempt resume if token provided and within 7 days
    if (opts.resumeToken) {
      const tokenHash = hashToken(opts.resumeToken);
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const existing = await prisma.surveyResponse.findFirst({
        where: {
          surveyId: survey.id,
          resumeTokenHash: tokenHash,
          deletedAt: null,
          startedAt: { gte: sevenDaysAgo },
        },
        include: {
          answers: { select: { questionId: true, value: true } },
          consents: { select: { type: true, granted: true } },
        },
      });
      if (existing) {
        await prisma.surveyEvent.create({
          data: {
            surveyId: survey.id,
            responseId: existing.id,
            event: "survey_resumed",
            step: existing.lastStep,
            channel: existing.channel,
          },
        });
        return {
          responseId: existing.id,
          responseCode: existing.responseCode,
          resumeToken: opts.resumeToken,
          resumed: true,
          lastStep: existing.lastStep,
          ageBand: existing.ageBand,
          completedAt: existing.completedAt,
          answers: existing.answers,
          consents: existing.consents,
        };
      }
    }

    // 2. Create fresh response
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const channel = (opts.channel || opts.linkCode || "direct").toLowerCase().slice(0, 40);

    let responseCode = generateResponseCode();
    for (let i = 0; i < 4; i++) {
      const exists = await prisma.surveyResponse.findUnique({ where: { responseCode } });
      if (!exists) break;
      responseCode = generateResponseCode();
    }

    const created = await prisma.surveyResponse.create({
      data: {
        responseCode,
        surveyId: survey.id,
        resumeTokenHash: tokenHash,
        channel,
        linkCode: opts.linkCode || channel,
        deviceType: opts.deviceType || "mobile",
        noticeVersion: survey.noticeVersion,
      },
    });

    await prisma.surveyEvent.create({
      data: {
        surveyId: survey.id,
        responseId: created.id,
        event: "survey_opened",
        step: 0,
        channel,
      },
    });

    return {
      responseId: created.id,
      responseCode: created.responseCode,
      resumeToken: rawToken,
      resumed: false,
      lastStep: 0,
      ageBand: null,
      completedAt: null,
      answers: [],
      consents: [],
    };
  }

  private static async verifyResponseOwner(responseId: string, resumeToken?: string) {
    if (!resumeToken) throw new AppError("Resume token required.", 401);
    const tokenHash = hashToken(resumeToken);
    const response = await prisma.surveyResponse.findFirst({
      where: { id: responseId, resumeTokenHash: tokenHash, deletedAt: null },
    });
    if (!response) throw new AppError("Survey session not found or expired.", 404);
    return response;
  }

  static async saveStep(
    responseId: string,
    resumeToken: string | undefined,
    payload: {
      step: number;
      ageBand?: string | null;
      completed?: boolean;
      answers?: { questionId: string; value: any; screenMs?: number }[];
      consents?: { type: "adult" | "research" | "call" | "updates"; granted: boolean }[];
      contact?: { firstName: string; whatsapp: string } | null;
    }
  ) {
    const response = await this.verifyResponseOwner(responseId, resumeToken);

    await prisma.$transaction(async (tx) => {
      if (payload.answers && payload.answers.length > 0) {
        for (const ans of payload.answers) {
          await tx.surveyAnswer.upsert({
            where: {
              responseId_questionId: { responseId: response.id, questionId: ans.questionId },
            },
            create: {
              responseId: response.id,
              questionId: ans.questionId,
              value: ans.value ?? null,
              screenMs: ans.screenMs ?? null,
            },
            update: {
              value: ans.value ?? null,
              screenMs: ans.screenMs ?? null,
              answeredAt: new Date(),
            },
          });
        }
      }

      if (payload.consents && payload.consents.length > 0) {
        for (const c of payload.consents) {
          await tx.surveyConsent.upsert({
            where: {
              responseId_type: { responseId: response.id, type: c.type },
            },
            create: {
              responseId: response.id,
              type: c.type,
              granted: c.granted,
              noticeVersion: response.noticeVersion,
            },
            update: {
              granted: c.granted,
              grantedAt: new Date(),
              withdrawnAt: c.granted ? null : new Date(),
            },
          });
        }
      }

      if (payload.contact && payload.contact.firstName && payload.contact.whatsapp) {
        const nameEnc = encryptNote(payload.contact.firstName.trim());
        const phoneEnc = encryptNote(payload.contact.whatsapp.trim());
        const deleteAfter = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await tx.surveyContact.upsert({
          where: { responseId: response.id },
          create: {
            responseId: response.id,
            firstNameEnc: nameEnc.ciphertext,
            firstNameIv: nameEnc.iv,
            whatsappEnc: phoneEnc.ciphertext,
            whatsappIv: phoneEnc.iv,
            deleteAfter,
          },
          update: {
            firstNameEnc: nameEnc.ciphertext,
            firstNameIv: nameEnc.iv,
            whatsappEnc: phoneEnc.ciphertext,
            whatsappIv: phoneEnc.iv,
            deleteAfter,
          },
        });
      }

      const nextStep = Math.max(response.lastStep, payload.step);
      await tx.surveyResponse.update({
        where: { id: response.id },
        data: {
          lastStep: nextStep,
          ...(payload.ageBand !== undefined ? { ageBand: payload.ageBand } : {}),
          ...(payload.completed && !response.completedAt ? { completedAt: new Date() } : {}),
        },
      });

      await tx.surveyEvent.create({
        data: {
          surveyId: response.surveyId,
          responseId: response.id,
          event: payload.completed ? "survey_submitted" : "answer_saved",
          step: payload.step,
          channel: response.channel,
        },
      });
    });

    return { saved: true, responseCode: response.responseCode };
  }

  static async recordEvent(
    responseId: string,
    resumeToken: string | undefined,
    data: { event: string; step?: number }
  ) {
    const response = await this.verifyResponseOwner(responseId, resumeToken);
    await prisma.surveyEvent.create({
      data: {
        surveyId: response.surveyId,
        responseId: response.id,
        event: data.event,
        step: data.step ?? response.lastStep,
        channel: response.channel,
      },
    });
    return { ok: true };
  }

  static async withdrawResponse(responseId: string, resumeToken: string | undefined) {
    const response = await this.verifyResponseOwner(responseId, resumeToken);
    await prisma.$transaction(async (tx) => {
      await tx.surveyResponse.update({
        where: { id: response.id },
        data: { deletedAt: new Date() },
      });
      await tx.surveyConsent.updateMany({
        where: { responseId: response.id },
        data: { withdrawnAt: new Date() },
      });
      await tx.surveyContact.deleteMany({
        where: { responseId: response.id },
      });
      await tx.surveyEvent.create({
        data: {
          surveyId: response.surveyId,
          responseId: response.id,
          event: "response_deleted",
          step: response.lastStep,
          channel: response.channel,
        },
      });
    });
    return { deleted: true };
  }

  // ── Admin Methods ─────────────────────────────────────────────────────────

  static async listSurveys() {
    await ensureParentPulseSurveySeeded();
    const surveys = await prisma.survey.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: {
            responses: { where: { deletedAt: null } },
          },
        },
      },
    });
    return surveys;
  }

  static async getSurveyById(id: string) {
    const survey = await prisma.survey.findUnique({ where: { id } });
    if (!survey) throw new AppError("Survey not found.", 404);
    return survey;
  }

  static async createSurvey(data: {
    slug: string;
    title: string;
    subtitle?: string | null;
    noticeVersion?: string;
    isActive?: boolean;
    config: any;
  }) {
    const existing = await prisma.survey.findUnique({ where: { slug: data.slug } });
    if (existing) throw new AppError("A survey with this slug already exists.", 409);

    return prisma.survey.create({
      data: {
        slug: data.slug,
        title: data.title,
        subtitle: data.subtitle ?? null,
        noticeVersion: data.noticeVersion || "pp-consent-v1",
        isActive: data.isActive ?? true,
        config: data.config,
      },
    });
  }

  static async updateSurvey(
    id: string,
    data: {
      slug?: string;
      title?: string;
      subtitle?: string | null;
      noticeVersion?: string;
      isActive?: boolean;
      config?: any;
    }
  ) {
    const existing = await prisma.survey.findUnique({ where: { id } });
    if (!existing) throw new AppError("Survey not found.", 404);
    if (data.slug && data.slug !== existing.slug) {
      const conflict = await prisma.survey.findUnique({ where: { slug: data.slug } });
      if (conflict) throw new AppError("Slug is already in use.", 409);
    }
    return prisma.survey.update({
      where: { id },
      data,
    });
  }

  static async deleteSurvey(id: string) {
    await prisma.survey.delete({ where: { id } });
    return { deleted: true };
  }

  static async getSurveyAnalytics(surveyId: string, filters: { band?: string; channel?: string }) {
    const survey = await prisma.survey.findUnique({ where: { id: surveyId } });
    if (!survey) throw new AppError("Survey not found.", 404);

    const where: any = { surveyId, deletedAt: null };
    if (filters.band && filters.band !== "all") where.ageBand = filters.band;
    if (filters.channel && filters.channel !== "all") where.channel = filters.channel;

    const [allResponses, filteredResponses] = await Promise.all([
      prisma.surveyResponse.findMany({
        where: { surveyId, deletedAt: null },
        select: { id: true, channel: true, ageBand: true, lastStep: true, completedAt: true, startedAt: true },
      }),
      prisma.surveyResponse.findMany({
        where,
        include: {
          answers: true,
          consents: true,
          contact: { select: { id: true, callStatus: true } },
        },
        orderBy: { startedAt: "desc" },
      }),
    ]);

    const started = filteredResponses.length;
    const completedList = filteredResponses.filter((r) => Boolean(r.completedAt));
    const completed = completedList.length;
    const completionRate = started > 0 ? Math.round((completed / started) * 100) : 0;
    const callOptIns = filteredResponses.filter((r) =>
      r.consents.some((c) => c.type === "call" && c.granted)
    ).length;

    // Median completion duration (minutes)
    const durationsMin = completedList
      .map((r) => (r.completedAt!.getTime() - r.startedAt.getTime()) / 60000)
      .filter((m) => m > 0 && m < 120)
      .sort((a, b) => a - b);
    const medianDuration = durationsMin[Math.floor(durationsMin.length / 2)];
    const medianTimeMin =
      medianDuration !== undefined ? Math.round(medianDuration * 10) / 10 : 0;

    // 11-step drop-off funnel
    const STEP_LABELS = [
      "Welcome",
      "Consent",
      "Her age",
      "Sound familiar?",
      "Readiness",
      "Top 3",
      "Peek inside",
      "Money talk",
      "First step",
      "Trust",
      "About you & Gift",
    ];
    const funnel = STEP_LABELS.map((label, stepIdx) => {
      const reached = filteredResponses.filter((r) => r.lastStep >= stepIdx).length;
      return { step: stepIdx, label, count: reached };
    }).map((item, idx, arr) => {
      const prev = idx === 0 ? item.count : (arr[idx - 1]?.count ?? item.count);
      const lost = Math.max(0, prev - item.count);
      const widthPct = started > 0 ? Math.round((item.count / started) * 100) : 0;
      return { ...item, lost, widthPct };
    });

    // Channels breakdown (over allResponses or band-filtered)
    const config = (survey.config as any) || {};
    const channelDefs: { code: string; label: string }[] = config.channels || [];
    const channelMap = new Map<string, { code: string; label: string; started: number; done: number }>();
    for (const ch of channelDefs) {
      channelMap.set(ch.code, { code: ch.code, label: ch.label, started: 0, done: 0 });
    }
    for (const r of allResponses) {
      if (filters.band && filters.band !== "all" && r.ageBand !== filters.band) continue;
      const code = r.channel || "direct";
      const entry = channelMap.get(code) || { code, label: code, started: 0, done: 0 };
      entry.started += 1;
      if (r.completedAt) entry.done += 1;
      channelMap.set(code, entry);
    }
    const channels = Array.from(channelMap.values()).map((c) => ({
      ...c,
      rate: c.started > 0 ? Math.round((c.done / c.started) * 100) : 0,
    }));

    // Age-band segments
    const bands: any[] = config.bands || [];
    const segments = bands.map((band) => {
      const bandCompleted = completedList.filter((r) => r.ageBand === band.id);
      const n = bandCompleted.length;

      // Top problem (Q04)
      const probCounts = new Map<string, number>();
      let readySum = 0;
      let readyCount = 0;
      const maxPays: number[] = [];
      const tierCounts = new Map<string, number>();
      const feelCounts = new Map<string, number>();

      for (const r of bandCompleted) {
        for (const a of r.answers) {
          if (a.questionId === "Q04" && Array.isArray(a.value)) {
            for (const idx of a.value) {
              const prob = band.probs?.[Number(idx)];
              const label = prob?.label || String(idx);
              probCounts.set(label, (probCounts.get(label) || 0) + 1);
            }
          } else if (a.questionId === "Q05" && typeof a.value === "number") {
            readySum += a.value + 1; // 0..4 -> 1..5
            readyCount += 1;
          } else if (a.questionId === "Q12" && typeof a.value === "number") {
            maxPays.push(a.value);
          } else if (a.questionId === "Q10") {
            const val = String(a.value ?? "None");
            tierCounts.set(val, (tierCounts.get(val) || 0) + 1);
          } else if (a.questionId === "Q11") {
            const val = String(a.value ?? "");
            if (val) feelCounts.set(val, (feelCounts.get(val) || 0) + 1);
          }
        }
      }

      let topProb = "—";
      let topPct = "0%";
      if (probCounts.size > 0 && n > 0) {
        const sorted = Array.from(probCounts.entries()).sort((a, b) => b[1] - a[1]);
        const top = sorted[0];
        if (top) {
          topProb = top[0];
          topPct = `${Math.round((top[1] / n) * 100)}%`;
        }
      }

      maxPays.sort((a, b) => a - b);
      const medianMaxPay =
        maxPays.length > 0 ? (maxPays[Math.floor(maxPays.length / 2)] ?? 0) : 0;

      const TIER_COLORS: Record<string, string> = {
        Digital: "#3D5BC2",
        Essentials: "#2F8F6B",
        Plus: "#7A3E8E",
        None: "#C9BBD6",
      };
      const tierNames = [...(band.tiers || []).map((t: any) => t.name), "None"];
      const tierTotal = Array.from(tierCounts.values()).reduce((s, v) => s + v, 0) || 1;
      const tiers = tierNames.map((name) => {
        const cnt = tierCounts.get(name) || 0;
        return {
          label: name,
          pct: `${Math.round((cnt / tierTotal) * 100)}%`,
          color: TIER_COLORS[name] || "#8E7CC3",
        };
      });

      const FEEL_LABELS = ["Too cheap", "Bargain", "Fair", "Pricey", "Too much"];
      const FEEL_COLORS = ["#8E7CC3", "#2F8F6B", "#5E9C6B", "#E2A673", "#B23A3A"];
      const feelTotal = Array.from(feelCounts.values()).reduce((s, v) => s + v, 0) || 1;
      const feels = FEEL_LABELS.map((label, idx) => {
        const cnt = (feelCounts.get(label) || 0) + (feelCounts.get(String(idx)) || 0);
        return {
          label,
          pct: `${Math.round((cnt / feelTotal) * 100)}%`,
          color: FEEL_COLORS[idx],
        };
      });

      return {
        id: band.id,
        name: band.name,
        age: band.age,
        color: band.color,
        n,
        topProb,
        topPct,
        ready: readyCount > 0 ? (readySum / readyCount).toFixed(1) : "—",
        maxPay: medianMaxPay > 0 ? `₹${medianMaxPay.toLocaleString("en-IN")}` : "—",
        tiers,
        feels,
      };
    });

    // Latest responses summary (top 50)
    const latestResponses = filteredResponses.slice(0, 50).map((r) => {
      const ansMap = new Map(r.answers.map((a) => [a.questionId, a.value]));
      const hasCall = r.consents.some((c) => c.type === "call" && c.granted);
      return {
        id: r.id,
        responseCode: r.responseCode,
        channel: r.channel,
        ageBand: r.ageBand || "—",
        tier: String(ansMap.get("Q10") ?? "—"),
        feel: String(ansMap.get("Q11") ?? "—"),
        maxPay: typeof ansMap.get("Q12") === "number" ? `₹${Number(ansMap.get("Q12")).toLocaleString("en-IN")}` : "—",
        status: r.completedAt ? "Done" : `Step ${r.lastStep}`,
        isCompleted: Boolean(r.completedAt),
        callOptIn: hasCall,
        startedAt: r.startedAt,
        completedAt: r.completedAt,
        answers: r.answers,
        consents: r.consents,
        noticeVersion: r.noticeVersion,
      };
    });

    return {
      survey: { id: survey.id, slug: survey.slug, title: survey.title, noticeVersion: survey.noticeVersion },
      kpis: { started, completed, completionRate, callOptIns, medianTimeMin },
      funnel,
      channels,
      segments,
      latestResponses,
    };
  }

  static async deleteResponse(responseId: string) {
    await prisma.$transaction(async (tx) => {
      await tx.surveyResponse.update({
        where: { id: responseId },
        data: { deletedAt: new Date() },
      });
      await tx.surveyContact.deleteMany({ where: { responseId } });
    });
    return { deleted: true };
  }

  static async exportCsv(surveyId: string, type: "answers" | "calls") {
    const survey = await prisma.survey.findUnique({ where: { id: surveyId } });
    if (!survey) throw new AppError("Survey not found.", 404);

    if (type === "calls") {
      const contacts = await prisma.surveyContact.findMany({
        where: { response: { surveyId, deletedAt: null } },
        include: { response: { select: { responseCode: true, ageBand: true, channel: true, startedAt: true } } },
        orderBy: { createdAt: "desc" },
      });
      const header = ["Response Code", "First Name", "WhatsApp", "Age Band", "Channel", "Call Status", "Delete After"];
      const rows = contacts.map((c) => {
        let name = "";
        let phone = "";
        try {
          name = decryptNote(c.firstNameEnc, c.firstNameIv);
          phone = decryptNote(c.whatsappEnc, c.whatsappIv);
        } catch {
          name = "[decryption error]";
          phone = "[decryption error]";
        }
        return [
          c.response.responseCode,
          name,
          phone,
          c.response.ageBand || "",
          c.response.channel,
          c.callStatus,
          c.deleteAfter.toISOString().split("T")[0],
        ]
          .map(escapeCsvCell)
          .join(",");
      });
      return [header.join(","), ...rows].join("\n");
    }

    const responses = await prisma.surveyResponse.findMany({
      where: { surveyId, deletedAt: null },
      include: { answers: true },
      orderBy: { startedAt: "desc" },
    });
    const qIds = Array.from({ length: 19 }, (_, i) => `Q${String(i + 1).padStart(2, "0")}`);
    const header = ["Response Code", "Channel", "Age Band", "Last Step", "Started At", "Completed At", ...qIds];
    const rows = responses.map((r) => {
      const ansMap = new Map(r.answers.map((a) => [a.questionId, a.value]));
      return [
        r.responseCode,
        r.channel,
        r.ageBand || "",
        r.lastStep,
        r.startedAt.toISOString(),
        r.completedAt ? r.completedAt.toISOString() : "",
        ...qIds.map((q) => {
          const val = ansMap.get(q);
          return typeof val === "object" && val !== null ? JSON.stringify(val) : (val ?? "");
        }),
      ]
        .map(escapeCsvCell)
        .join(",");
    });
    return [header.join(","), ...rows].join("\n");
  }
}
