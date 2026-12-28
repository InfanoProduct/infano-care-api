import { z } from "zod";

export const startSurveySchema = z.object({
  body: z.object({
    resumeToken: z.string().min(8).max(128).optional(),
    channel: z.string().trim().max(40).optional(),
    linkCode: z.string().trim().max(64).optional(),
    deviceType: z.string().trim().max(40).optional(),
  }),
});

export const saveStepSchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
  body: z.object({
    step: z.number().int().min(0).max(20),
    ageBand: z.string().trim().max(20).optional().nullable(),
    completed: z.boolean().optional(),
    answers: z
      .array(
        z.object({
          questionId: z.string().trim().min(1).max(32),
          value: z.any(),
          screenMs: z.number().int().min(0).max(3600000).optional(),
        })
      )
      .optional(),
    consents: z
      .array(
        z.object({
          type: z.enum(["adult", "research", "call", "updates"]),
          granted: z.boolean(),
        })
      )
      .optional(),
    contact: z
      .object({
        firstName: z.string().trim().min(1).max(80),
        whatsapp: z.string().trim().min(7).max(20),
      })
      .optional()
      .nullable(),
  }),
});

export const recordEventSchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
  body: z.object({
    event: z.enum([
      "survey_opened",
      "consent_given",
      "screen_viewed",
      "answer_saved",
      "survey_left",
      "survey_resumed",
      "survey_submitted",
      "gift_opened",
      "share_clicked",
      "response_deleted",
    ]),
    step: z.number().int().min(0).max(20).optional(),
  }),
});

export const createSurveySchema = z.object({
  body: z.object({
    slug: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens only"),
    title: z.string().trim().min(2).max(140),
    subtitle: z.string().trim().max(300).optional().nullable(),
    noticeVersion: z.string().trim().max(40).optional(),
    isActive: z.boolean().optional(),
    config: z.record(z.any()),
  }),
});

export const updateSurveySchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
  body: z.object({
    slug: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    title: z.string().trim().min(2).max(140).optional(),
    subtitle: z.string().trim().max(300).optional().nullable(),
    noticeVersion: z.string().trim().max(40).optional(),
    isActive: z.boolean().optional(),
    config: z.record(z.any()).optional(),
  }),
});
