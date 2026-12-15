import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createClient> | undefined;
};

function createClient() {
  return new PrismaClient({
    // Keep SQL and raw Prisma exceptions out of stdout.
    log: [{ emit: "event", level: "error" }],
    omit: {
      supportTicket: { trackingHash:true, intakeKey:true },
      learnerProfile: { periodStatus: true, worries: true },
      communityPost: { journalData: true, journalEntryId: true },
      learnerLessonProgress: { pauseThinkAnswers: true, reflectAnswers: true },
      learnerCheckinAttempt: { answers: true },
      learnerActivityResult: { flags: true },
    },
  });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export * from "@prisma/client";
