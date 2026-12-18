import { prisma } from "../../db/client.js";

export class MindfulService {
  static async getActiveActivities() {
    return prisma.mindfulActivity.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    });
  }

  static async getActivityById(id: string) {
    return prisma.mindfulActivity.findUnique({
      where: { id },
    });
  }

  static async completeActivity(userId: string, activityId: string) {
    // 1. Mark as completed by user (upsert to avoid duplicates)
    await prisma.userMindfulActivity.upsert({
      where: { userId_mindfulActivityId: { userId, mindfulActivityId: activityId } },
      update: { completedAt: new Date() },
      create: { userId, mindfulActivityId: activityId },
    });

    const activity = await prisma.mindfulActivity.findUnique({ where: { id: activityId } });
    if (!activity) return null;

    // Award mindfulness points
    const { GamificationService } = await import("../rewards/gamification.service.js");
    const xp = activity.points || 30;
    const coins = Math.max(5, Math.round(xp / 5));
    await GamificationService.awardPoints(
      userId,
      xp,
      coins,
      "mindfulness",
      activityId,
      `Completed Mindful Minute: ${activity.title}`
    );
    let totalPoints = xp;

    return { success: true, pointsEarned: totalPoints };
  }

  // Admin methods
  static async createActivity(data: any) {
    return prisma.mindfulActivity.create({ data });
  }
}
