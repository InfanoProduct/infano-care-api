import cron from "node-cron";
import { prisma } from "../db/client.js";
import { redis } from "../db/redis.js";
import { logger } from "../config/logger.js";
import { FirebaseService } from "../common/services/firebase.service.js";
import { NotificationDispatcher } from "../modules/notifications/notifications.service.js";

async function acquireCronLock(jobName: string, ttlSeconds: number): Promise<boolean> {
  try {
    const key = `cron:lock:${jobName}`;
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, ttlSeconds);
      return true;
    }
    return false;
  } catch (err) {
    logger.warn({ err, jobName }, "[CRON] Redis lock failed; proceeding locally");
    return true;
  }
}

function getIstTimeParts(now = new Date()): { dateKey: string; totalMinutes: number } {
  const istStr = now.toLocaleString("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  // e.g. "2026-12-17, 18:30"
  const [datePart, timePart] = istStr.split(",").map((s) => s.trim());
  const [hStr, mStr] = (timePart || "00:00").split(":");
  return {
    dateKey: datePart || now.toISOString().slice(0, 10),
    totalMinutes: Number(hStr || 0) * 60 + Number(mStr || 0),
  };
}

function parseNudgeTimeMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const mins = Number(match[2]);
  const period = match[3]?.toUpperCase();
  if (period === "PM" && hours < 12) hours += 12;
  if (period === "AM" && hours === 12) hours = 0;
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return hours * 60 + mins;
}

export function initParentJobs() {
  // 1. Run every minute to check for expert sessions starting in 15 minutes
  let isCheckingExpertSessions = false;
  cron.schedule("*/1 * * * *", async () => {
    if (isCheckingExpertSessions) return;
    isCheckingExpertSessions = true;
    try {
      const locked = await acquireCronLock("expert_session_15m", 50);
      if (!locked) return;

      const now = new Date();
      const fifteenMinutesFromNow = new Date(now.getTime() + 16 * 60 * 1000);

      const sessions = await prisma.expertSessionSchedule.findMany({
        where: {
          status: "SCHEDULED",
          scheduledAt: {
            gte: now,
            lte: fifteenMinutesFromNow,
          },
        },
        include: {
          expert: { include: { profile: true } },
          user: { include: { profile: true } },
        },
      });

      for (const session of sessions) {
        if (!session.userId || !session.user) continue;

        const expertName = session.expert.profile?.displayName || session.expert.username || "Expert";
        const userName = session.user.profile?.displayName || session.user.username || "User";

        // Notify user if not already notified
        const userAlreadyNotified = await prisma.notificationHistory.findFirst({
          where: {
            userId: session.userId,
            type: "sessionReminder15Min",
            payload: { path: ["sessionId"], equals: session.id },
          },
        });

        if (!userAlreadyNotified) {
          const title = "Session Starting Soon";
          const body = `Your session with ${expertName} starts in 15 minutes.`;
          const deepLink = `infano://expert/chat/${session.id}`;

          await prisma.notificationHistory.create({
            data: {
              userId: session.userId,
              type: "sessionReminder15Min",
              title,
              body,
              deepLink,
              payload: { sessionId: session.id },
            },
          });

          if (session.user.fcmToken) {
            try {
              await FirebaseService.sendPushNotification(session.user.fcmToken, {
                title,
                body,
                deepLink,
                data: { notificationType: "sessionReminder15Min", sessionId: session.id },
              });
            } catch (err) {
              logger.error({ err, sessionId: session.id }, "Failed to send push notification for 15 min reminder to user");
            }
          }

          if (session.user.email || session.user.phone) {
            await NotificationDispatcher.dispatch({
              type: "SESSION_REMINDER_15M",
              idempotencyKey: `session-15m:${session.id}:user:${session.userId}`,
              recipient: {
                userId: session.userId,
                name: userName,
                email: session.user.email || session.user.parentEmail,
                phone: session.user.phone,
              },
              data: {
                recipientName: userName,
                counterpartName: expertName,
                meetLink: session.meetLink || undefined,
              },
            }).catch((err) => logger.error({ err, sessionId: session.id }, "Failed to dispatch 15m reminder to user"));
          }
        }

        // Notify expert if not already notified
        const expertAlreadyNotified = await prisma.notificationHistory.findFirst({
          where: {
            userId: session.expertId,
            type: "sessionReminder15Min",
            payload: { path: ["sessionId"], equals: session.id },
          },
        });

        if (!expertAlreadyNotified) {
          const title = "Session Starting Soon";
          const body = `Your session with ${userName} starts in 15 minutes.`;
          const deepLink = `infano://expert/chat/${session.id}`;

          await prisma.notificationHistory.create({
            data: {
              userId: session.expertId,
              type: "sessionReminder15Min",
              title,
              body,
              deepLink,
              payload: { sessionId: session.id },
            },
          });

          if (session.expert.fcmToken) {
            try {
              await FirebaseService.sendPushNotification(session.expert.fcmToken, {
                title,
                body,
                deepLink,
                data: { notificationType: "sessionReminder15Min", sessionId: session.id },
              });
            } catch (err) {
              logger.error({ err, sessionId: session.id }, "Failed to send push notification for 15 min reminder to expert");
            }
          }

          if (session.expert.email || session.expert.phone) {
            await NotificationDispatcher.dispatch({
              type: "SESSION_REMINDER_15M",
              idempotencyKey: `session-15m:${session.id}:expert:${session.expertId}`,
              recipient: {
                userId: session.expertId,
                name: expertName,
                email: session.expert.email,
                phone: session.expert.phone,
              },
              data: {
                recipientName: expertName,
                counterpartName: userName,
                meetLink: session.meetLink || undefined,
              },
            }).catch((err) => logger.error({ err, sessionId: session.id }, "Failed to dispatch 15m reminder to expert"));
          }
        }
      }
    } catch (error: any) {
      logger.warn(`[ParentCron] Expert session check skipped/errored: ${error?.message || error}`);
    } finally {
      isCheckingExpertSessions = false;
    }
  });

  // 2. Weekly Parent Digest (Sundays at 10:00 AM)
  cron.schedule("0 10 * * 0", async () => {
    logger.info("[CRON] Running Weekly Parent Digest job...");
    try {
      const locked = await acquireCronLock("weekly_parent_digest", 300);
      if (!locked) return;

      const { dateKey } = getIstTimeParts();
      const learners = await prisma.learnerProfile.findMany({
        include: {
          parent: { include: { profile: true } },
        },
      });

      for (const learner of learners) {
        if (!learner.parentId || !learner.parent) continue;

        const parent = learner.parent;
        const parentName = parent.profile?.displayName || "Parent";
        const teenName = learner.name || "your daughter";
        const title = "📊 Weekly Learner Digest Ready";
        const body = `Review ${teenName}'s weekly wellness milestones and 3 suggested conversation starters for this week 💙`;
        const deepLink = "infano://dashboard";
        const type = "PARENT_WEEKLY_DIGEST";

        await prisma.notificationHistory.create({
          data: {
            userId: learner.parentId,
            type,
            title,
            body,
            deepLink,
            payload: { learnerId: learner.id },
            sentAt: new Date(),
          },
        });

        if (parent.fcmToken) {
          try {
            await FirebaseService.sendPushNotification(parent.fcmToken, {
              title,
              body,
              deepLink,
              data: { notificationType: type, learnerId: learner.id },
            });
          } catch (err) {
            logger.error({ err, parentId: learner.parentId }, "Failed to send weekly digest push to parent");
          }
        }

        if (parent.phone && parent.whatsappWeeklySummary) {
          await NotificationDispatcher.dispatch({
            type: "WEEKLY_PARENT_SUMMARY",
            category: "MARKETING",
            idempotencyKey: `weekly-summary:${learner.id}:${dateKey}`,
            recipient: {
              userId: parent.id,
              name: parentName,
              phone: parent.phone,
            },
            data: {
              parentName,
              learnerName: teenName,
              summaryText: body,
            },
          }).catch((err) => logger.error({ err, parentId: parent.id }, "Failed to dispatch WhatsApp weekly summary"));
        }
      }
    } catch (error) {
      logger.error({ err: error }, "[CRON] Error in Weekly Parent Digest job");
    }
  });

  // 3. Daily WhatsApp Lesson Nudge (runs every 30 minutes, matches user's whatsappNudgeTime in IST)
  cron.schedule("*/30 * * * *", async () => {
    try {
      const locked = await acquireCronLock("whatsapp_lesson_nudge", 1500);
      if (!locked) return;

      const { dateKey, totalMinutes } = getIstTimeParts();
      const parents = await prisma.user.findMany({
        where: {
          whatsappLessonNudge: true,
          phone: { not: null },
        },
        select: {
          id: true,
          phone: true,
          whatsappNudgeTime: true,
          profile: { select: { displayName: true } },
          learners: { select: { name: true }, take: 1, orderBy: { createdAt: "asc" } },
        },
      });

      for (const parent of parents) {
        const targetMins = parseNudgeTimeMinutes(parent.whatsappNudgeTime || "6:30 PM");
        if (targetMins === null) continue;
        // Match current 30-minute window
        if (Math.abs(totalMinutes - targetMins) >= 30) continue;

        const parentName = parent.profile?.displayName || "Parent";
        const learnerName = parent.learners[0]?.name || "your daughter";

        await NotificationDispatcher.dispatch({
          type: "LESSON_NUDGE",
          category: "MARKETING",
          idempotencyKey: `lesson-nudge:${parent.id}:${dateKey}`,
          recipient: {
            userId: parent.id,
            name: parentName,
            phone: parent.phone,
          },
          data: {
            parentName,
            learnerName,
          },
        }).catch((err) => logger.error({ err, userId: parent.id }, "Failed to dispatch WhatsApp lesson nudge"));
      }
    } catch (error) {
      logger.error({ err: error }, "[CRON] Error in Daily WhatsApp Lesson Nudge job");
    }
  });
}
