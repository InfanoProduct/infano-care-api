import { AppError } from "../../common/middleware/errorHandler.js";
import { authenticSignature, matchesCapture } from "../shop/payment-integrity.js";
import { progressReport } from "./progress-report.js";
import { prisma } from "../../db/client.js";
import { normalizePhone } from "../../common/utils/phone.js";
import Razorpay from "razorpay";
import { env } from "../../config/env.js";
import crypto from "crypto";
import { FirebaseService } from "../../common/services/firebase.service.js";
import { smsProvider } from "../auth/sms.service.js";

const razorpay = new Razorpay({
  key_id: env.RAZORPAY_KEY_ID || "rzp_test_mock",
  key_secret: env.RAZORPAY_KEY_SECRET || "mock_secret",
});

export class ParentService {
  static async invite(_senderId: string, _rawReceiverPhone: string) {
    throw new Error("Family link is no longer supported. Daughters are now managed directly as Learner Profiles under your parent account.");
  }

  static async getLinks(_userId: string) {
    return [];
  }

  static async cancelInvite(_userId: string, _linkId: string) {
    return { success: true };
  }

  static async acceptInvite(_userId: string, _linkId: string) {
    return { success: true };
  }

  static async getDashboardSummary(userId: string) {
    // 1. Find daughter profile directly under parent
    const learner = await prisma.learnerProfile.findFirst({
      where: { parentId: userId },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    });

    if (!learner) return {isLinked:false};
    const daughterName = learner.name;
    const learnerWhere = {learnerId:learner.id};

    // 2. Active Course Chapter (latest LearnerLessonProgress)
    const activeProgress = await prisma.learnerLessonProgress.findFirst({
      where: { ...learnerWhere, completedAt: { not: null } },
      orderBy: { updatedAt: "desc" },
      select: { learnerId: true, lesson: { select: { chapterId: true, chapter: { select: { worldName: true } } } } }
    });

    let activeJourney = null;
    if (activeProgress?.lesson.chapter) {
      const lesson = activeProgress.lesson;
      const chapterId = lesson.chapterId;
      const totalLessons = await prisma.courseLesson.count({ where: { chapterId } });
      const completedCount = await prisma.learnerLessonProgress.count({
        where: {
          learnerId: activeProgress.learnerId,
          lesson: { chapterId },
          completedAt: { not: null }
        }
      });
      const percentComplete = totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;

      activeJourney = {
        name: lesson.chapter.worldName,
        percentComplete,
        thumbnailUrl: null
      };
    }

    return { isLinked: true, daughterName, learnerId: learner?.id ?? null, activeJourney };
  }

  static async getDaughterReport(parentId: string, subjectId: string) {
    return progressReport(prisma, parentId, subjectId);
  }

  // --- Expert Session Methods ---

  static async getExpertSlots(expertId: string) {
    const expert = await prisma.user.findUnique({
      where: { id: expertId },
      include: { calendarSettings: true }
    });
    
    if (!expert || expert.role !== 'EXPERT') {
      throw new Error("Expert not found");
    }

    const settings = expert.calendarSettings || {
      timezone: "Asia/Kolkata",
      reschedulePolicy: "24 hours prior",
      bookingPeriodMonths: 2,
      defaultAvailability: {},
      blockDates: []
    };

    const slots: string[] = [];
    const now = new Date();
    // Generate up to bookingPeriodMonths
    const maxDays = (settings.bookingPeriodMonths || 2) * 30;
    
    for (let i = 1; i <= maxDays; i++) {
      const date = new Date(now);
      date.setDate(date.getDate() + i);
      const dayName = date.toLocaleDateString('en-US', { weekday: 'long' });
      const dateString = date.toISOString().split('T')[0] || "";
      
      const blockDates = (settings.blockDates as string[]) || [];
      if (blockDates.includes(dateString)) {
        continue;
      }

      const defaultAvailability = (settings.defaultAvailability as Record<string, {start: string, end: string}[]>) || {};
      const daySlots = defaultAvailability[dayName];
      if (daySlots && Array.isArray(daySlots)) {
        for (const slot of daySlots) {
           const startParts = (slot.start || "00:00").split(':');
           const endParts = (slot.end || "00:00").split(':');
           let currentHour = parseInt(startParts[0] || "0");
           let endHour = parseInt(endParts[0] || "0");
           
           while (currentHour < endHour) {
             const slotTime = new Date(date);
             slotTime.setHours(currentHour, parseInt(startParts[1] || "0"), 0, 0);
             slots.push(slotTime.toISOString());
             currentHour++;
           }
        }
      }
    }

    const bookedSessions = await prisma.expertSessionSchedule.findMany({
      where: {
        expertId: expertId,
        scheduledAt: { gte: now }
      },
      select: { scheduledAt: true }
    });
    const bookedTimes = bookedSessions.map(s => s.scheduledAt.toISOString());
    const availableSlots = slots.filter(slot => !bookedTimes.includes(slot));
    
    return {
      settings: {
        timezone: settings.timezone,
        reschedulePolicy: settings.reschedulePolicy,
        bookingPeriodMonths: settings.bookingPeriodMonths
      },
      availableSlots
    };
  }
  static async getExperts(specialisation?: string) {
    const whereClause: any = { role: "EXPERT" };
    if (specialisation) {
      whereClause.profile = { specialisation: { contains: specialisation, mode: "insensitive" } };
    }
    
    const experts = await prisma.user.findMany({
      where: whereClause,
      include: { profile: true }
    });
    
    return experts.map(expert => ({
      id: expert.id,
      displayName: expert.profile?.displayName || expert.username,
      specialisation: expert.profile?.specialisation || "General Expert",
      consultationPrice: expert.profile?.consultationPrice || 500,
      avatarUrl: expert.profile?.userId, // mock photo handling
      availableSlots: ["2026-06-01T10:00:00Z", "2026-06-02T14:00:00Z"] // mock available slots
    }));
  }

  static async bookExpertSession(userId: string, expertId: string, scheduledAt: string, currency?: string, amount?: number) {
    const expert = await prisma.user.findUnique({
      where: { id: expertId },
      include: { profile: true }
    });
    if (!expert) throw new Error("Expert not found");

    const basePrice = expert.profile?.consultationPrice || 500;
    const resolvedCurrency = (currency || "INR").toUpperCase();
    let finalPrice: number | undefined;
    if (!finalPrice) {
      if (resolvedCurrency === "USD") {
        finalPrice = Math.round((basePrice / 83) * 100) / 100;
      } else if (resolvedCurrency === "GBP") {
        finalPrice = Math.round((basePrice / 105) * 100) / 100;
      } else {
        finalPrice = basePrice;
      }
    }
    
    const options = {
      amount: Math.round(finalPrice * 100),
      currency: resolvedCurrency,
      receipt: `rcpt_${Date.now()}_expert`,
      notes: {
        product_type: "expert_consultation",
        rbi_purpose_code: "P1006",
        expert_id: expertId,
        account_id: userId,
        slot: new Date(scheduledAt).toISOString(),
      }
    };
    
    const order = await razorpay.orders.create(options);
    
    // Instead of creating a DB order, we return the Razorpay order 
    // to the frontend, and handle schedule creation in verify
    return {
      razorpayOrderId: order.id,
      amount: options.amount,
      currency: options.currency,
      expertId,
      scheduledAt,
      razorpayKeyId: env.RAZORPAY_KEY_ID || ""
    };
  }

  static async verifyExpertSessionPayment(userId: string, data: {
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string,
    expertId: string,
    scheduledAt: Date
  }) {
    if (!authenticSignature(env.RAZORPAY_KEY_SECRET,data.razorpayOrderId + "|" + data.razorpayPaymentId,data.razorpaySignature)) {
      throw new AppError("Invalid payment signature.",401);
    }
    const paymentOrder = await razorpay.orders.fetch(data.razorpayOrderId);
    const notes = paymentOrder.notes;
    if (notes?.product_type !== "expert_consultation" || notes?.account_id !== userId ||
        notes?.expert_id !== data.expertId || notes?.slot !== new Date(data.scheduledAt).toISOString()) {
      throw new AppError("Payment does not match the booking.",409);
    }
    const payment = await razorpay.payments.fetch(data.razorpayPaymentId);
    if (!matchesCapture(payment,{orderId:data.razorpayOrderId,paymentId:data.razorpayPaymentId,
      amount:Number(paymentOrder.amount),currency:paymentOrder.currency})) throw new AppError("Payment capture could not be confirmed.",409);

    // Determine teenId if the user is a parent booking for teen
    const parentBookingLink = await prisma.parentLink.findFirst({
      where: { parentId: userId, status: "LINKED" }
    });

    const targetUserId = parentBookingLink && parentBookingLink.teenId ? parentBookingLink.teenId : userId;

    // Find general linkage for notifying parent/teen
    const link = await prisma.parentLink.findFirst({
      where: {
        OR: [
          { teenId: targetUserId },
          { parentId: targetUserId }
        ],
        status: "LINKED"
      }
    });

    // Retrieve expert to check session price
    const expert = await prisma.user.findUnique({
      where: { id: data.expertId },
      include: { profile: true }
    });
    const price = Number(paymentOrder.amount)/100;

    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT true FROM (SELECT pg_advisory_xact_lock(hashtext(${data.razorpayOrderId}))) AS lock_row`;
      const existing = await tx.expertSessionSchedule.findFirst({where:{razorpayOrderId:data.razorpayOrderId}});
      if (existing) return {schedule:existing, created:false};
      const schedule = await tx.expertSessionSchedule.create({
      data: {
        userId: targetUserId,
        expertId: data.expertId,
        scheduledAt: data.scheduledAt,
        status: "SCHEDULED",
        razorpayPaymentId: data.razorpayPaymentId,
        razorpayOrderId: data.razorpayOrderId,
        amount: price
      }
      });
      return {schedule,created:true};
    });
    const {schedule} = result;
    if (!result.created) return schedule;

    try {
      const expertName = expert?.profile?.displayName || expert?.username || "Expert";
      const targetUser = await prisma.user.findUnique({
        where: { id: targetUserId },
        include: { profile: true }
      });
      const userName = targetUser?.profile?.displayName || targetUser?.username || "User";
      const formattedDate = new Date(data.scheduledAt).toLocaleString();

      // 1. Notify User/Teen
      const userTitle = "Expert Session Scheduled";
      const userBody = `Your session with ${expertName} is scheduled for ${formattedDate}.`;
      const deepLink = `infano://expert/chat/${schedule.id}`;

      await prisma.notificationHistory.create({
        data: {
          userId: targetUserId,
          type: "sessionScheduled",
          title: userTitle,
          body: userBody,
          deepLink,
          sentAt: new Date()
        }
      });

      if (targetUser?.fcmToken) {
        try {
          await FirebaseService.sendPushNotification(targetUser.fcmToken, {
            title: userTitle,
            body: userBody,
            deepLink,
            data: { notificationType: "sessionScheduled", sessionId: schedule.id }
          });
        } catch (err) {
          console.error("Failed to send push notification to user for scheduled session");
        }
      }

      // 2. Notify Linked Partner if linked
      if (link) {
        const partnerId = targetUserId === link.teenId ? link.parentId : link.teenId;
        if (partnerId) {
          const partnerUser = await prisma.user.findUnique({
            where: { id: partnerId }
          });
          const parentBody = `The session for ${userName} with ${expertName} is scheduled for ${formattedDate}.`;

          await prisma.notificationHistory.create({
            data: {
              userId: partnerId,
              type: "sessionScheduled",
              title: userTitle,
              body: parentBody,
              deepLink,
              sentAt: new Date()
            }
          });

          if (partnerUser?.fcmToken) {
            try {
              await FirebaseService.sendPushNotification(partnerUser.fcmToken, {
                title: userTitle,
                body: parentBody,
                deepLink,
                data: { notificationType: "sessionScheduled", sessionId: schedule.id }
              });
            } catch (err) {
              console.error("Failed to send push notification to partner for scheduled session");
            }
          }
        }
      }

      // 3. Notify Expert
      const expertTitle = "New Session Booked";
      const expertBody = `A new session with ${userName} has been booked for ${formattedDate}.`;

      await prisma.notificationHistory.create({
        data: {
          userId: data.expertId,
          type: "sessionScheduled",
          title: expertTitle,
          body: expertBody,
          deepLink,
          sentAt: new Date()
        }
      });

      if (expert?.fcmToken) {
        try {
          await FirebaseService.sendPushNotification(expert.fcmToken, {
            title: expertTitle,
            body: expertBody,
            deepLink,
            data: { notificationType: "sessionScheduled", sessionId: schedule.id }
          });
        } catch (err) {
          console.error("Failed to send push notification to expert for scheduled session");
        }
      }
    } catch (err) {
      console.error("Failed to send notifications for scheduled session");
    }

    return schedule;
  }

  static async getExpertSessions(userId: string) {
    const link = await prisma.parentLink.findFirst({
      where: { parentId: userId, status: "LINKED" }
    });
    
    const targetUserId = link && link.teenId ? link.teenId : userId;
    
    return prisma.expertSessionSchedule.findMany({
      where: { userId: targetUserId },
      include: {
        expert: { include: { profile: true } }
      },
      orderBy: { scheduledAt: "desc" }
    });
  }

  static async cancelExpertSession(userId: string, sessionId: string) {
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Session not found");

    const link = await prisma.parentLink.findFirst({ where: { parentId: userId, status: "LINKED" }});
    const validUserIds = [userId];
    if (link && link.teenId) validUserIds.push(link.teenId);

    if (!session.userId || !validUserIds.includes(session.userId)) {
      throw new Error("Unauthorized to cancel this session");
    }

    const hoursUntil = (session.scheduledAt.getTime() - Date.now()) / (1000 * 60 * 60);
    if (hoursUntil < 6) {
      throw new Error("Cannot cancel session within 6 hours of scheduled time");
    }

    const cancelled = await prisma.expertSessionSchedule.update({
      where: { id: sessionId },
      data: { status: "CANCELLED" }
    });

    // Notify Expert (simulated via log — no NotificationHistory model yet)

    return cancelled;
  }

  static async rescheduleExpertSession(userId: string, sessionId: string, newScheduledAt: Date) {
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id: sessionId } });
    if (!session) throw new Error("Session not found");

    if (!session.userId) {
      throw new Error("Cannot reschedule batch session individually");
    }

    const link = await prisma.parentLink.findFirst({
      where: {
        OR: [
          { teenId: session.userId },
          { parentId: session.userId }
        ],
        status: "LINKED"
      }
    });
    const validUserIds = [session.userId];
    if (link && link.parentId) validUserIds.push(link.parentId);

    if (!validUserIds.includes(userId)) {
      throw new Error("Unauthorized to reschedule this session");
    }

    const hoursUntil = (session.scheduledAt.getTime() - Date.now()) / (1000 * 60 * 60);
    if (hoursUntil < 6) {
      throw new Error("Cannot reschedule session within 6 hours of original time");
    }

    const rescheduled = await prisma.expertSessionSchedule.update({
      where: { id: sessionId },
      data: { scheduledAt: newScheduledAt }
    });

    try {
      // Fetch expert details
      const expert = await prisma.user.findUnique({
        where: { id: session.expertId },
        include: { profile: true }
      });
      const expertName = expert?.profile?.displayName || expert?.username || "Expert";

      // Fetch user details
      const targetUser = session.userId ? await prisma.user.findUnique({
        where: { id: session.userId },
        include: { profile: true }
      }) : null;
      const userName = targetUser?.profile?.displayName || targetUser?.username || "User";

      // Formatted date-time
      const formattedDate = new Date(newScheduledAt).toLocaleString();

      const userTitle = "Expert Session Rescheduled";
      const userBody = `Your session with ${expertName} has been rescheduled to ${formattedDate}.`;
      const deepLink = `infano://expert/chat/${sessionId}`;

      // 1. Notify User/Teen
      if (session.userId) {
        await prisma.notificationHistory.create({
          data: {
            userId: session.userId,
            type: "sessionRescheduled",
            title: userTitle,
            body: userBody,
            deepLink,
            sentAt: new Date()
          }
        });
      }

      if (targetUser?.fcmToken) {
        try {
          await FirebaseService.sendPushNotification(targetUser.fcmToken, {
            title: userTitle,
            body: userBody,
            deepLink,
            data: { notificationType: "sessionRescheduled", sessionId }
          });
        } catch (err) {
          console.error("Failed to send push notification to user for rescheduled session");
        }
      }

      // 2. Notify Linked Partner if link exists
      if (link) {
        const partnerId = session.userId === link.teenId ? link.parentId : link.teenId;
        if (partnerId) {
          const partnerUser = await prisma.user.findUnique({
            where: { id: partnerId }
          });
          const parentBody = `The session for ${userName} with ${expertName} has been rescheduled to ${formattedDate}.`;

          await prisma.notificationHistory.create({
            data: {
              userId: partnerId,
              type: "sessionRescheduled",
              title: userTitle,
              body: parentBody,
              deepLink,
              sentAt: new Date()
            }
          });

          if (partnerUser?.fcmToken) {
            try {
              await FirebaseService.sendPushNotification(partnerUser.fcmToken, {
                title: userTitle,
                body: parentBody,
                deepLink,
                data: { notificationType: "sessionRescheduled", sessionId }
              });
            } catch (err) {
              console.error("Failed to send push notification to partner for rescheduled session");
            }
          }
        }
      }

      // 3. Notify Expert
      const expertTitle = "Session Rescheduled";
      const expertBody = `Your session with ${userName} has been rescheduled to ${formattedDate}.`;

      await prisma.notificationHistory.create({
        data: {
          userId: session.expertId,
          type: "sessionRescheduled",
          title: expertTitle,
          body: expertBody,
          deepLink,
          sentAt: new Date()
        }
      });

      if (expert?.fcmToken) {
        try {
          await FirebaseService.sendPushNotification(expert.fcmToken, {
            title: expertTitle,
            body: expertBody,
            deepLink,
            data: { notificationType: "sessionRescheduled", sessionId }
          });
        } catch (err) {
          console.error("Failed to send push notification to expert for rescheduled session");
        }
      }
    } catch (err) {
      console.error("Failed to send notifications for rescheduled session");
    }

    return rescheduled;
  }

  // --- Resource Library Methods ---

  static async getResources(categoryId?: string) {
    // We filter by published and non-deleted posts
    const whereClause: any = { isPublished: true, isDeleted: false };
    if (categoryId) {
      whereClause.tags = { has: categoryId };
    }
    
    return prisma.blogPost.findMany({
      where: whereClause,
      include: {
        categories: true,
        author: true
      },
      orderBy: { publishedAt: "desc" }
    });
  }

  static async bookmarkResource(userId: string, postId: string) {
    return prisma.articleBookmark.create({
      data: {
        userId,
        postId
      }
    });
  }

  static async unbookmarkResource(userId: string, postId: string) {
    return prisma.articleBookmark.deleteMany({
      where: {
        userId,
        postId
      }
    });
  }

  static async getBookmarks(userId: string) {
    const bookmarks = await prisma.articleBookmark.findMany({
      where: { userId },
      include: {
        post: {
          include: { categories: true, author: true }
        }
      },
      orderBy: { createdAt: "desc" }
    });

    return bookmarks.map(b => b.post);
  }

  static async getTeenParentBookmarks(teenId: string) {
    // Find the linked parent(s)
    const links = await prisma.parentLink.findMany({
      where: { teenId, status: "LINKED" }
    });

    if (!links.length) return [];

    const parentIds = links.map(l => l.parentId).filter(Boolean) as string[];
    
    const bookmarks = await prisma.articleBookmark.findMany({
      where: { userId: { in: parentIds } },
      include: {
        post: {
          include: { categories: true, author: true }
        }
      },
      orderBy: { createdAt: "desc" }
    });

    // Deduplicate in case multiple parents bookmarked the same article
    const uniquePosts = new Map();
    for (const b of bookmarks) {
      if (!uniquePosts.has(b.postId)) {
        uniquePosts.set(b.postId, b.post);
      }
    }

    return Array.from(uniquePosts.values());
  }

  static async getNotifications(userId: string) {
    try {
      // 1. Check for latest WeeklyChallenge
      const latestChallenge = await prisma.weeklyChallenge.findFirst({
        orderBy: { startDate: "desc" }
      });

      // 2. Check for latest published BlogPost
      const latestPost = await prisma.blogPost.findFirst({
        where: { isPublished: true },
        orderBy: { createdAt: "desc" }
      });

      // 3. Check for linked teen inactivity
      const parentLinks = await prisma.parentLink.findMany({
        where: { parentId: userId, status: "LINKED" },
        include: { teen: { include: { profile: true } } }
      });
      for (const link of parentLinks) {
        if (link.teen) {
          const inactiveDuration = Date.now() - link.teen.updatedAt.getTime();
          if (inactiveDuration >= 7 * 24 * 60 * 60 * 1000) {
            const teenName = link.teen.profile?.displayName || "your daughter";
            const existing = await prisma.notificationHistory.findFirst({
              where: { userId, type: "inactivityAlert", body: { contains: teenName } }
            });
            if (!existing) {
              await prisma.notificationHistory.create({
                data: {
                  userId,
                  type: "inactivityAlert",
                  title: "daughter inactivity alert",
                  body: `${teenName} has not logged in for 7 days. consider starting a conversation.`,
                  sentAt: new Date(Date.now() - 24 * 60 * 60 * 1000) // 1 day ago
                }
              });
            }
          }
        }
      }

      // 4. Check for upcoming expert sessions for user OR their linked partner
      const link = await prisma.parentLink.findFirst({
        where: {
          OR: [
            { teenId: userId },
            { parentId: userId }
          ],
          status: "LINKED"
        }
      });

      const partnerId = link ? (userId === link.teenId ? link.parentId : link.teenId) : null;
      const targetUserIds = [userId];
      if (partnerId) targetUserIds.push(partnerId);

      const sessions = await prisma.expertSessionSchedule.findMany({
        where: {
          userId: { in: targetUserIds },
          status: "SCHEDULED",
          scheduledAt: {
            gte: new Date(),
            lte: new Date(Date.now() + 24 * 60 * 60 * 1000) // within next 24 hours
          }
        },
        include: { program: true }
      });
      for (const session of sessions) {
        const durationMs = session.scheduledAt.getTime() - Date.now();
        const hoursLeft = Math.ceil(durationMs / (60 * 60 * 1000));
        const programTitle = session.program?.title ? session.program.title.toLowerCase() : "expert session";
        
        let alertBody = "";
        if (session.userId === userId) {
          alertBody = `reminder: expert session for program '${programTitle}' starts in ${hoursLeft} hours.`;
        } else if (session.userId) {
          const targetUser = await prisma.user.findUnique({
            where: { id: session.userId },
            include: { profile: true }
          });
          const targetUserName = targetUser?.profile?.displayName || targetUser?.username || "your family member";
          alertBody = `reminder: expert session for ${targetUserName} of program '${programTitle}' starts in ${hoursLeft} hours.`;
        } else {
          alertBody = `reminder: expert session for program '${programTitle}' starts in ${hoursLeft} hours.`;
        }
        
        const existing = await prisma.notificationHistory.findFirst({
          where: { userId, type: "upcomingSessions", body: { contains: programTitle } }
        });
        if (!existing) {
          await prisma.notificationHistory.create({
            data: {
              userId,
              type: "upcomingSessions",
              title: "upcoming expert session",
              body: alertBody,
              sentAt: new Date()
            }
          });
        }
      }

      // 5. Generate weekly challenge prompt notification
      if (latestChallenge) {
        const themeLower = latestChallenge.theme.toLowerCase();
        const existing = await prisma.notificationHistory.findFirst({
          where: { userId, type: "weeklyPrompt", body: { contains: themeLower } }
        });
        if (!existing) {
          await prisma.notificationHistory.create({
            data: {
              userId,
              type: "weeklyPrompt",
              title: "new weekly prompt",
              body: `fresh conversation starter: '${themeLower}' is now active.`,
              sentAt: latestChallenge.createdAt
            }
          });
        }
      }

      // 6. Generate blog post notification
      if (latestPost) {
        const titleLower = latestPost.title.toLowerCase();
        const existing = await prisma.notificationHistory.findFirst({
          where: { userId, type: "newResource", body: { contains: titleLower } }
        });
        if (!existing) {
          await prisma.notificationHistory.create({
            data: {
              userId,
              type: "newResource",
              title: "new library resource",
              body: `expert article: '${titleLower}' has been added to the library.`,
              sentAt: latestPost.createdAt
            }
          });
        }
      }
    } catch (err) {
      console.error('Failed to generate real database notifications');
    }

    // Return all active (un-dismissed) notifications
    return await prisma.notificationHistory.findMany({
      where: {
        userId,
        openedAt: null
      },
      orderBy: { sentAt: "desc" }
    });
  }

  static async dismissNotification(userId: string, id: string) {
    return prisma.notificationHistory.updateMany({
      where: {
        id,
        userId
      },
      data: {
        openedAt: new Date()
      }
    });
  }

  static async clearAllNotifications(userId: string) {
    return prisma.notificationHistory.updateMany({
      where: {
        userId,
        openedAt: null
      },
      data: {
        openedAt: new Date()
      }
    });
  }

  static async findOrCreateUserForPublicBooking(phone: string, email: string, name: string) {
    const { normalizePhone } = await import("../../common/utils/phone.js");
    const normalizedPhone = normalizePhone(phone);

    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { phone: normalizedPhone },
          { phone: phone }
        ]
      },
      include: { profile: true }
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          phone: normalizedPhone,
          email: email || null,
          role: "TEEN",
          accountStatus: "PENDING_SETUP",
          profile: {
            create: {
              displayName: name || "Guest User"
            }
          }
        },
        include: { profile: true }
      });
    } else if (email && !user.email) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { email },
        include: { profile: true }
      });
    }

    return user;
  }

  static async bookPublicExpertSession(data: { expertId: string; scheduledAt: string; name: string; phone: string; email: string; currency?: string; amount?: number; }) {
    if (!data.expertId || !data.scheduledAt || !data.name || !data.phone || !data.email) {
      throw new Error("Missing required fields for booking (expertId, scheduledAt, name, phone, email)");
    }
    
    const user = await this.findOrCreateUserForPublicBooking(data.phone, data.email, data.name);
    
    const expert = await prisma.user.findUnique({
      where: { id: data.expertId },
      include: { profile: true }
    });
    if (!expert) throw new Error("Expert not found");

    const basePrice = expert.profile?.consultationPrice || 500;
    const resolvedCurrency = (data.currency || "INR").toUpperCase();
    let finalPrice: number | undefined;
    if (!finalPrice) {
      if (resolvedCurrency === "USD") {
        finalPrice = Math.round((basePrice / 83) * 100) / 100;
      } else if (resolvedCurrency === "GBP") {
        finalPrice = Math.round((basePrice / 105) * 100) / 100;
      } else {
        finalPrice = basePrice;
      }
    }
    
    const options = {
      amount: Math.round(finalPrice * 100),
      currency: resolvedCurrency,
      receipt: `rcpt_${Date.now()}_expert`,
      notes: {
        product_type: "expert_consultation",
        rbi_purpose_code: "P1006",
        expert_id: data.expertId,
        account_id: user.id,
        slot: new Date(data.scheduledAt).toISOString(),
      }
    };
    
    const order = await razorpay.orders.create(options);
    
    return {
      razorpayOrderId: order.id,
      amount: options.amount,
      currency: options.currency,
      expertId: data.expertId,
      scheduledAt: data.scheduledAt,
      userId: user.id,
      razorpayKeyId: env.RAZORPAY_KEY_ID || ""
    };
  }

  static async verifyPublicExpertSessionPayment(data: {
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string,
    expertId: string,
    scheduledAt: Date,
    name: string,
    phone: string,
    email: string
  }) {
    if (!data.expertId || !data.scheduledAt || !data.name || !data.phone || !data.email) {
      throw new Error("Missing required fields for verification (expertId, scheduledAt, name, phone, email)");
    }

    const user = await this.findOrCreateUserForPublicBooking(data.phone, data.email, data.name);

    return this.verifyExpertSessionPayment(user.id, {
      razorpayOrderId: data.razorpayOrderId,
      razorpayPaymentId: data.razorpayPaymentId,
      razorpaySignature: data.razorpaySignature,
      expertId: data.expertId,
      scheduledAt: data.scheduledAt
    });
  }

  /**
   * Notifies linked parents when a teen daughter triggers a crisis/distress event (in chat or journal)
   */
  static async notifyParentOfCrisis(teenId: string, source: "chat" | "journal" | "peerline", details?: { category?: string }) {
    try {
      const links = await prisma.parentLink.findMany({
        where: { teenId, status: "LINKED" },
        include: {
          parent: { include: { profile: true } },
          teen: { include: { profile: true } }
        }
      });

      if (!links.length) return;

      const teen = links[0]?.teen;
      const teenName = teen?.profile?.displayName || teen?.username || "Your daughter";

      // Rate limiting: max 1 alert per 4 hours to avoid overwhelm
      const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000);

      for (const link of links) {
        if (!link.parent || !link.parentId) continue;

        const parent = link.parent;
        const recentAlert = await prisma.notificationHistory.findFirst({
          where: {
            userId: parent.id,
            type: "DAUGHTER_CRISIS_ALERT",
            sentAt: { gte: fourHoursAgo }
          }
        });

        if (recentAlert) continue;

        const title = `💜 Sensitive Alert: Check in with ${teenName}`;
        const sourceLabel = source === "journal" 
          ? "logged a difficult emotional reflection in her journal"
          : "expressed feelings of sadness or emotional distress in the app";
        const body = `${teenName} recently ${sourceLabel}. Consider reaching out with a gentle, supportive check-in.`;
        const deepLink = "infano://account/family";

        // 1. In-App Notification Record
        await prisma.notificationHistory.create({
          data: {
            userId: parent.id,
            type: "DAUGHTER_CRISIS_ALERT",
            title,
            body,
            deepLink,
            payload: { teenId, source, details: details || {} },
            sentAt: new Date()
          }
        });

        // 2. Firebase Push Notification
        if (parent.fcmToken) {
          try {
            await FirebaseService.sendPushNotification(parent.fcmToken, {
              title,
              body,
              deepLink,
              data: {
                notificationType: "DAUGHTER_CRISIS_ALERT",
                teenId,
                source
              }
            });
          } catch (pushErr) {
            console.error("Failed to send crisis alert push to parent");
          }
        }

        // 3. SMS Alert for critical chat distress
        if (parent.phone && source !== "journal") {
          try {
            await smsProvider.sendAlert(
              parent.phone,
              `Infano Care: ${teenName} recently expressed feelings of emotional distress in the app. Please check in with her with a gentle, supportive conversation. 💙`
            );
          } catch (smsErr) {
            console.error("Failed to send crisis SMS to parent");
          }
        }
      }
    } catch (err) {
      console.error("Failed to process parent crisis alert");
    }
  }
}
