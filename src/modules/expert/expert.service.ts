import { prisma } from "../../db/client.js";
import { logger } from "../../config/logger.js";

export class ExpertService {

  static async getCalendarSettings(expertId: string) {
    const settings = await prisma.expertCalendarSettings.findUnique({
      where: { userId: expertId }
    });
    return settings;
  }

  static async updateCalendarSettings(expertId: string, data: any) {
    const settings = await prisma.expertCalendarSettings.upsert({
      where: { userId: expertId },
      update: {
        timezone: data.timezone,
        reschedulePolicy: data.reschedulePolicy,
        bookingPeriodMonths: data.bookingPeriodMonths,
        defaultAvailability: data.defaultAvailability,
        blockDates: data.blockDates,
      },
      create: {
        userId: expertId,
        timezone: data.timezone || "Asia/Kolkata",
        reschedulePolicy: data.reschedulePolicy || "24 hours prior",
        bookingPeriodMonths: data.bookingPeriodMonths || 2,
        defaultAvailability: data.defaultAvailability || {},
        blockDates: data.blockDates || [],
      }
    });
    return settings;
  }

  static async getSessions(expertId: string) {
    return await prisma.expertSessionSchedule.findMany({
      where: { expertId },
      include: {
        user: { select: { username: true, profile: { select: { displayName: true } } } }
      },
      orderBy: { scheduledAt: "desc" }
    });
  }

  static async completeSession(expertId: string, sessionId: string) {
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Session not found");
    if (session.expertId !== expertId) throw new Error("Unauthorized: this session does not belong to you");

    return await prisma.expertSessionSchedule.update({
      where: { id: sessionId },
      data: { status: "COMPLETED" }
    });
  }

  static async updateSessionStatus(expertId: string, sessionId: string, status: string) {
    const allowedStatuses = new Set(["CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "RESCHEDULED", "NO_SHOW"]);
    if (!allowedStatuses.has(status)) throw new Error("Invalid session status");
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Session not found");
    if (session.expertId !== expertId) throw new Error("Unauthorized: this session does not belong to you");

    return await prisma.expertSessionSchedule.update({
      where: { id: sessionId },
      data: { status }
    });
  }

  static async updateSessionMeetLink(expertId: string, sessionId: string, meetLink: string) {
    const trimmed = (meetLink || "").trim();
    if (trimmed) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error("Invalid meeting link URL");
      }
      if (parsed.protocol !== "https:") {
        throw new Error("Meeting link must use https://");
      }
    }
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Session not found");
    if (session.expertId !== expertId) throw new Error("Unauthorized: this session does not belong to you");
    const updated = await prisma.expertSessionSchedule.update({
      where: { id: sessionId },
      data: { meetLink: trimmed }
    });
    return updated;
  }

  static async rescheduleSession(expertId: string, sessionId: string, scheduledAt: string) {
    const nextDate = new Date(scheduledAt);
    if (isNaN(nextDate.getTime()) || nextDate.getTime() < Date.now() - 60_000) {
      throw new Error("Scheduled date must be a valid future date");
    }
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Session not found");
    if (session.expertId !== expertId) throw new Error("Unauthorized: this session does not belong to you");

    const updated = await prisma.expertSessionSchedule.update({
      where: { id: sessionId },
      data: {
        scheduledAt: nextDate,
        status: "RESCHEDULED"
      }
    });
    return updated;
  }

  // --- RESTORED CHAT METHODS ---


  async listExperts(userId: string) {
    try {
      const experts = await prisma.user.findMany({
        where: { role: 'EXPERT' as any },
        select: {
          id: true,
          profile: {
            select: {
              displayName: true,
              pronouns: true,
            }
          },
          expertChats: {
            where: { userId },
            select: {
              id: true,
              messages: {
                where: {
                  isRead: false,
                  NOT: { senderId: userId }
                },
                select: { id: true }
              }
            }
          }
        }
      });

      return experts.map(expert => {
        const chat = expert.expertChats[0];
        return {
          id: expert.id,
          profile: expert.profile,
          unreadCount: chat ? chat.messages.length : 0
        };
      });
    } catch (error) {
      logger.error(error as any, 'Error in ExpertService.listExperts:');
      throw error;
    }
  }

  async getOrCreateSession(userId: string, expertId: string) {
    try {
      let session = await prisma.expertChatSession.findFirst({
        where: {
          OR: [
            { userId, expertId },
            { userId: expertId, expertId: userId }
          ]
        }
      });

      if (!session) {
        session = await prisma.expertChatSession.create({
          data: {
            userId,
            expertId,
            status: 'active'
          }
        });
      }

      return session;
    } catch (error) {
      logger.error(error as any, 'Error in ExpertService.getOrCreateSession:');
      throw error;
    }
  }

  async getMessages(sessionId: string) {
    try {
      return await prisma.expertChatMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'asc' }
      });
    } catch (error) {
      logger.error(error as any, 'Error in ExpertService.getMessages:');
      throw error;
    }
  }

  async getExpertSessions(expertId: string) {
    try {
      const sessions = await prisma.expertChatSession.findMany({
        where: { expertId },
        include: {
          user: {
            select: {
              id: true,
              profile: {
                select: {
                  displayName: true,
                }
              }
            }
          },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        },
        orderBy: { lastMsgAt: 'desc' }
      });

      const sessionsWithUnread = await Promise.all(sessions.map(async (session: any) => {
        const unreadCount = await prisma.expertChatMessage.count({
          where: {
            sessionId: session.id,
            isRead: false,
            NOT: { senderId: expertId }
          }
        });
        return { ...session, unreadCount };
      }));

      return sessionsWithUnread;
    } catch (error) {
      logger.error(error as any, 'Error in ExpertService.getExpertSessions:');
      throw error;
    }
  }

  async saveMessage(sessionId: string, senderId: string, content: string) {
    try {
      const message = await prisma.expertChatMessage.create({
        data: {
          sessionId,
          senderId,
          content
        }
      });

      const session = await prisma.expertChatSession.update({
        where: { id: sessionId },
        data: { lastMsgAt: new Date() },
        include: {
          user: { select: { id: true, fcmToken: true, profile: { select: { displayName: true } } } },
          expert: { select: { id: true, fcmToken: true, profile: { select: { displayName: true } } } }
        }
      });

      // Send push notification to the recipient
      try {
        const isUserSender = session.userId === senderId;
        const recipient = isUserSender ? session.expert : session.user;
        const sender = isUserSender ? session.user : session.expert;
        const senderName = sender.profile?.displayName || (isUserSender ? 'User' : 'Expert');

        if (recipient && recipient.fcmToken) {
          const payload = {
            title: senderName,
            body: content,
            deepLink: `infano://expert/chat/${sessionId}`,
            data: {
              type: 'EXPERT_CHAT',
              sessionId,
            }
          };
          const { FirebaseService } = await import('../../common/services/firebase.service.js');
          FirebaseService.sendPushNotification(recipient.fcmToken, payload).catch(err => {
            logger.error({ err }, 'Failed to send Expert chat push notification');
          });
        }
      } catch (pushErr) {
        logger.error({ pushErr }, 'Error triggering expert chat push notification');
      }

      return message;
    } catch (error) {
      logger.error(error as any, 'Error in ExpertService.saveMessage:');
      throw error;
    }
  }

  async markAsRead(sessionId: string, userId: string) {
    try {
      return await prisma.expertChatMessage.updateMany({
        where: {
          sessionId,
          isRead: false,
          NOT: { senderId: userId }
        },
        data: { isRead: true }
      });
    } catch (error) {
      logger.error(error as any, 'Error in ExpertService.markAsRead:');
      throw error;
    }
  }
}

