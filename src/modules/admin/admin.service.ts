import { prisma } from "../../db/client.js";
import { redis } from "../../db/redis.js";
import { ShopService, invalidateShopCache } from "../shop/shop.service.js";
import bcrypt from "bcryptjs";
import { UserRole, Prisma } from "@prisma/client";
import { normalizePhone } from "../../common/utils/phone.js";
import crypto from "crypto";
import Razorpay from "razorpay";
import { env } from "../../config/env.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { logger } from "../../config/logger.js";

const razorpay = new Razorpay({
  key_id: env.RAZORPAY_KEY_ID || "",
  key_secret: env.RAZORPAY_KEY_SECRET || "",
});

// Fast in-memory cache for admin dashboard stats (30-second TTL)
const statsCache = new Map<string, { data: any; expiresAt: number }>();

export class AdminService {
  static async getStats(startDate?: Date, endDate?: Date) {
    const cacheKey = `${startDate?.getTime() || 'all'}_${endDate?.getTime() || 'all'}`;
    const cached = statsCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }

    const dateFilter = startDate && endDate ? { gte: startDate, lte: endDate } : undefined;

    // 1. Dynamic Growth Dates
    let currentStart = new Date();
    currentStart.setDate(currentStart.getDate() - 30);
    let currentEnd = new Date();

    let previousStart = new Date();
    previousStart.setDate(previousStart.getDate() - 60);
    let previousEnd = new Date();
    previousEnd.setDate(previousEnd.getDate() - 30);

    if (startDate && endDate) {
      currentStart = startDate;
      currentEnd = endDate;
      const durationMs = endDate.getTime() - startDate.getTime();
      previousStart = new Date(startDate.getTime() - durationMs);
      previousEnd = startDate;
    }

    const calculateGrowth = (current: number, previous: number): string => {
      if (previous === 0) {
        return current > 0 ? "↗ 100%" : "- 0%";
      }
      const pct = ((current - previous) / previous) * 100;
      if (pct === 0) return "- 0%";
      const arrow = pct > 0 ? "↗" : "↘";
      return `${arrow} ${Math.abs(Math.round(pct))}%`;
    };

    // 2. Trend Dates
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const trendUsersPromise = (startDate && endDate)
      ? prisma.user.findMany({
          where: {
            role: { in: ["TEEN", "PARENT", "GUARDIAN", "PEER"] },
            createdAt: { gte: startDate, lte: endDate }
          },
          select: { createdAt: true }
        })
      : prisma.user.findMany({
          where: {
            role: { in: ["TEEN", "PARENT", "GUARDIAN", "PEER"] },
            createdAt: { gte: sixMonthsAgo }
          },
          select: { createdAt: true }
        });

    const trendOrdersPromise = (startDate && endDate)
      ? prisma.order.findMany({
          where: {
            orderStatus: { not: "CANCELLED" },
            createdAt: { gte: startDate, lte: endDate }
          },
          select: { createdAt: true, totalAmount: true }
        })
      : prisma.order.findMany({
          where: {
            orderStatus: { not: "CANCELLED" },
            createdAt: { gte: sixMonthsAgo }
          },
          select: { createdAt: true, totalAmount: true }
        });

    // 3. Execute all 5 major sections concurrently with Promise.all
    const [
      [
        totalMembers,
        activeConsultations,
        totalJourneys,
        totalEpisodes,
        totalEnquiries,
        learningPrograms,
        books,
        blogs,
        schools,
        orders
      ],
      [bookRevenueResult, programRevenueResult, expertRevenueResult],
      [recentOrders, recentSchools, recentBookings, recentPrograms],
      [
        currMembers, prevMembers,
        currSchools, prevSchools,
        currPrograms, prevPrograms,
        currJourneys, prevJourneys,
        currBooks, prevBooks,
        currOrders, prevOrders,
        currRevResult, prevRevResult
      ],
      [trendUsers, trendOrders]
    ] = await Promise.all([
      // Group 1: Module Counts (Overall Lifetime Totals)
      Promise.all([
        prisma.user.count({ where: { role: { in: ["TEEN", "PARENT", "GUARDIAN", "PEER"] } } }),
        prisma.expertSessionSchedule.count({ where: { status: "SCHEDULED", programId: null } }),
        prisma.courseChapter.count(),
        prisma.courseLesson.count(),
        prisma.enquiry.count(),
        prisma.program.count(),
        prisma.product.count(),
        prisma.blogPost.count({ where: { isDeleted: false } }),
        prisma.school.count(),
        prisma.order.count()
      ]),

      // Group 2: Financial Metrics & Breakdown
      Promise.all([
        prisma.order.aggregate({
          _sum: { totalAmount: true },
          where: { orderStatus: { not: "CANCELLED" }, ...(dateFilter ? { createdAt: dateFilter } : {}) }
        }),
        prisma.programEnrollment.aggregate({
          _sum: { pricePaid: true },
          where: dateFilter ? { createdAt: dateFilter } : {}
        }),
        prisma.expertSessionSchedule.aggregate({
          _sum: { amount: true },
          where: { status: { not: "CANCELLED" }, programId: null, ...(dateFilter ? { scheduledAt: dateFilter } : {}) }
        })
      ]),

      // Group 3: Recent Activity Collections
      Promise.all([
        prisma.order.findMany({
          take: 5,
          orderBy: { createdAt: "desc" },
          where: dateFilter ? { createdAt: dateFilter } : {},
          include: {
            user: {
              select: {
                username: true,
                profile: {
                  select: { displayName: true }
                }
              }
            }
          }
        }),
        prisma.school.findMany({
          take: 5,
          orderBy: { mouSignedDate: "desc" },
          where: dateFilter ? { createdAt: dateFilter } : {}
        }),
        prisma.expertSessionSchedule.findMany({
          take: 5,
          where: { programId: null, ...(dateFilter ? { scheduledAt: dateFilter } : {}) },
          orderBy: { createdAt: "desc" },
          include: {
            user: {
              select: { profile: { select: { displayName: true } }, username: true }
            },
            expert: {
              select: { profile: { select: { displayName: true } }, username: true }
            }
          }
        }),
        prisma.program.findMany({
          take: 5,
          orderBy: { createdAt: "desc" },
          where: dateFilter ? { createdAt: dateFilter } : {},
          include: {
            enrollments: {
              select: {
                pricePaid: true
              }
            }
          }
        })
      ]),

      // Group 4: Dynamic Growth Percentages
      Promise.all([
        prisma.user.count({ where: { role: { in: ["TEEN", "PARENT", "GUARDIAN", "PEER"] }, createdAt: { gte: currentStart, lte: currentEnd } } }),
        prisma.user.count({ where: { role: { in: ["TEEN", "PARENT", "GUARDIAN", "PEER"] }, createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.school.count({ where: { createdAt: { gte: currentStart, lte: currentEnd } } }),
        prisma.school.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.program.count({ where: { createdAt: { gte: currentStart, lte: currentEnd } } }),
        prisma.program.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.courseChapter.count({ where: { createdAt: { gte: currentStart, lte: currentEnd } } }),
        prisma.courseChapter.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.product.count({ where: { createdAt: { gte: currentStart, lte: currentEnd } } }),
        prisma.product.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.order.count({ where: { createdAt: { gte: currentStart, lte: currentEnd } } }),
        prisma.order.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.order.aggregate({
          _sum: { totalAmount: true },
          where: { orderStatus: { not: "CANCELLED" }, createdAt: { gte: currentStart, lte: currentEnd } }
        }),
        prisma.order.aggregate({
          _sum: { totalAmount: true },
          where: { orderStatus: { not: "CANCELLED" }, createdAt: { gte: previousStart, lt: currentStart } }
        })
      ]),

      // Group 5: Trends Data
      Promise.all([trendUsersPromise, trendOrdersPromise])
    ]);

    const bookRevenue = bookRevenueResult._sum.totalAmount || 0;
    const programRevenue = programRevenueResult._sum.pricePaid || 0;
    const expertRevenue = expertRevenueResult._sum.amount || 0;
    const totalRevenue = bookRevenue + programRevenue + expertRevenue;

    const memberGrowth = calculateGrowth(currMembers, prevMembers);
    const schoolGrowth = calculateGrowth(currSchools, prevSchools);
    const programGrowth = calculateGrowth(currPrograms, prevPrograms);
    const journeyGrowth = calculateGrowth(currJourneys, prevJourneys);
    const bookGrowth = calculateGrowth(currBooks, prevBooks);
    const orderGrowth = calculateGrowth(currOrders, prevOrders);

    const currRev = currRevResult._sum.totalAmount || 0;
    const prevRev = prevRevResult._sum.totalAmount || 0;
    const revenueGrowth = calculateGrowth(currRev, prevRev);

    // 4. Dynamic Grouping Trends based on range
    const trends = [];
    const monthsNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    if (startDate && endDate) {
      const durationDays = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
      const usersInRange = trendUsers;
      const ordersInRange = trendOrders;

      if (durationDays <= 31) {
        // Group by Day
        const current = new Date(startDate);
        while (current <= endDate) {
          const dayLabel = current.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
          const year = current.getFullYear();
          const monthIndex = current.getMonth();
          const dayVal = current.getDate();

          const userCount = usersInRange.filter(u => {
            const uDate = new Date(u.createdAt);
            return uDate.getDate() === dayVal && uDate.getMonth() === monthIndex && uDate.getFullYear() === year;
          }).length;

          const dayRevenue = ordersInRange.filter(o => {
            const oDate = new Date(o.createdAt);
            return oDate.getDate() === dayVal && oDate.getMonth() === monthIndex && oDate.getFullYear() === year;
          }).reduce((sum, o) => sum + o.totalAmount, 0);

          trends.push({
            month: dayLabel,
            users: userCount,
            revenue: Math.round(dayRevenue)
          });

          current.setDate(current.getDate() + 1);
        }
      } else if (durationDays <= 180) {
        // Group by Week
        const current = new Date(startDate);
        let weekIndex = 1;
        while (current <= endDate) {
          const nextWeek = new Date(current);
          nextWeek.setDate(nextWeek.getDate() + 7);

          const weekLabel = `W${weekIndex}`;
          const userCount = usersInRange.filter(u => {
            const uDate = new Date(u.createdAt);
            return uDate >= current && uDate < nextWeek;
          }).length;

          const weekRevenue = ordersInRange.filter(o => {
            const oDate = new Date(o.createdAt);
            return oDate >= current && oDate < nextWeek;
          }).reduce((sum, o) => sum + o.totalAmount, 0);

          trends.push({
            month: weekLabel,
            users: userCount,
            revenue: Math.round(weekRevenue)
          });

          current.setDate(current.getDate() + 7);
          weekIndex++;
        }
      } else {
        // Group by Month
        const current = new Date(startDate);
        while (current <= endDate) {
          const mIndex = current.getMonth();
          const year = current.getFullYear();
          const monthLabel = `${monthsNames[mIndex]} ${year.toString().slice(-2)}`;

          const userCount = usersInRange.filter(u => {
            const uDate = new Date(u.createdAt);
            return uDate.getMonth() === mIndex && uDate.getFullYear() === year;
          }).length;

          const monthRevenue = ordersInRange.filter(o => {
            const oDate = new Date(o.createdAt);
            return oDate.getMonth() === mIndex && oDate.getFullYear() === year;
          }).reduce((sum, o) => sum + o.totalAmount, 0);

          trends.push({
            month: monthLabel,
            users: userCount,
            revenue: Math.round(monthRevenue)
          });

          current.setMonth(current.getMonth() + 1);
        }
      }
    } else {
      // Default: Last 6 Months Grouping Trends (include all community roles in members)
      const usersIn6Months = trendUsers;
      const ordersIn6Months = trendOrders;

      for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setMonth(d.getMonth() - i);
        const mIndex = d.getMonth();
        const monthLabel = monthsNames[mIndex];
        const year = d.getFullYear();

        const userCount = usersIn6Months.filter(u => {
          const uDate = new Date(u.createdAt);
          return uDate.getMonth() === mIndex && uDate.getFullYear() === year;
        }).length;

        const monthRevenue = ordersIn6Months.filter(o => {
          const oDate = new Date(o.createdAt);
          return oDate.getMonth() === mIndex && oDate.getFullYear() === year;
        }).reduce((sum, o) => sum + o.totalAmount, 0);

        trends.push({
          month: monthLabel,
          users: userCount,
          revenue: Math.round(monthRevenue)
        });
      }
    }

    const formattedRecentPrograms = recentPrograms.map((p) => {
      const enrolledCount = p.enrollments.length;
      const revenue = p.enrollments.reduce((sum, e) => sum + e.pricePaid, 0);
      return {
        id: p.id,
        title: p.title,
        tagline: p.tagline,
        duration: p.duration,
        price: p.price,
        enrolledCount,
        revenue,
        createdAt: p.createdAt
      };
    });

    const result = {
      totalMembers,
      activeConsultations,
      totalJourneys,
      totalEpisodes,
      totalEnquiries,
      learningPrograms,
      books,
      blogs,
      schools,
      orders,
      bookRevenue,
      programRevenue,
      expertRevenue,
      totalRevenue,
      recentOrders,
      recentSchools,
      recentBookings,
      recentPrograms: formattedRecentPrograms,
      trends,
      growth: revenueGrowth,
      memberGrowth,
      schoolGrowth,
      programGrowth,
      journeyGrowth,
      bookGrowth,
      orderGrowth
    };

    if (statsCache.size > 100) {
      statsCache.clear();
    }
    statsCache.set(cacheKey, { data: result, expiresAt: Date.now() + 30000 });

    return result;
  }

  static async getMentors() {
    return prisma.user.findMany({
      where: {
        profile: {
          mentorStatus: { not: "none" }
        }
      },
      include: {
        profile: true
      },
      orderBy: {
        username: "asc"
      }
    });
  }

  static async createUser(data: { username: string; password: string; phone: string; role: string; peerOnboarding?: boolean }) {
    const hashed = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        username: data.username,
        password: hashed,
        phone: normalizePhone(data.phone),
        role: data.role as UserRole,
        peerOnboarding: data.peerOnboarding ?? false,
      },
    });
    return user;
  }

  static async getUsers(
    page: number = 1,
    limit: number = 20,
    peerOnboarding?: boolean,
    role?: string,
    accountStatus?: string
  ) {
    const skip = (page - 1) * limit;

    const whereClause: any = {
      role: { in: ["TEEN", "PARENT", "PEER"] },
      accountStatus: { not: "DELETED" }
    };
    if (peerOnboarding !== undefined) {
      if (peerOnboarding) {
        whereClause.OR = [
          { peerOnboarding: true },
          { peerApplication: { isNot: null } },
          { role: "PEER" }
        ];
      } else {
        whereClause.peerOnboarding = false;
      }
    }
    if (role) {
      whereClause.role = role;
    }
    if (accountStatus) {
      whereClause.accountStatus = accountStatus;
    }

    const [users, total, activeCount, inactiveCount, peerCount, pendingCount] = await Promise.all([
      prisma.user.findMany({
        where: whereClause,
        skip,
        take: limit,
        include: {
          profile: true,
          peerApplication: true,
          learners: {
            select: {
              id: true,
              name: true,
              age: true
            }
          }
        },
        orderBy: { createdAt: "desc" }
      }),
      prisma.user.count({ where: whereClause }),
      prisma.user.count({ where: { role: { in: ["TEEN", "PARENT", "PEER"] }, accountStatus: "ACTIVE" } }),
      prisma.user.count({ where: { role: { in: ["TEEN", "PARENT", "PEER"] }, accountStatus: "SUSPENDED" } }),
      prisma.user.count({ where: { role: "PEER", accountStatus: { not: "DELETED" } } }),
      prisma.user.count({ where: { role: { in: ["TEEN", "PARENT", "PEER"] }, accountStatus: "PENDING_SETUP" } })
    ]);

    return {
      users,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit)
      },
      counts: {
        active: activeCount,
        inactive: inactiveCount,
        peer: peerCount,
        pending: pendingCount
      }
    };
  }

  static async getUserById(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, peerApplication: true }
    });
    if (!user) throw new Error('User not found');
    return user;
  }

  static async getUserOverview(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        peerApplication: true,
        programEnrollments: {
          include: {
            program: true
          }
        },
        scheduledSessions: {
          include: {
            expert: {
              select: {
                username: true,
                profile: { select: { displayName: true } }
              }
            }
          },
          orderBy: { scheduledAt: 'desc' }
        },
        orders: {
          include: {
            items: {
              include: {
                product: true
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (!user) throw new Error('User not found');

    // Run independent database queries in parallel
    const [learners, chapters, enquiries, parentLink, demoSessions] = await Promise.all([
      prisma.learnerProfile.findMany({
        where: { parentId: userId },
        include: {
          lessonProgress: { include: { lesson: true } },
          badgeAwards: { include: { badge: true } }
        },
        orderBy: { createdAt: 'asc' }
      }),
      prisma.courseChapter.findMany({
        orderBy: { sortOrder: 'asc' },
        include: {
          lessons: { orderBy: { sortOrder: 'asc' } }
        }
      }),
      prisma.enquiry.findMany({
        where: {
          OR: [
            ...(user.email ? [{ email: user.email }] : []),
            ...(user.phone ? [{ phone: user.phone }] : [])
          ]
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.parentLink.findFirst({
        where: {
          OR: [
            { parentId: userId, status: 'LINKED' },
            { teenId: userId, status: 'LINKED' }
          ]
        },
        include: {
          parent: {
            include: { profile: true }
          },
          teen: {
            include: { profile: true }
          }
        }
      }),
      prisma.demoSession.findMany({
        where: {
          OR: [
            ...(user.email ? [{ email: user.email }] : []),
            ...(user.phone ? [{ phone: user.phone }] : [])
          ]
        },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    // Calculate HerNext chapter progress across user's learner profile(s)
    const primaryLearner = learners[0] || null;
    const completedLessonSet = new Set<string>(primaryLearner?.completedLessons || []);
    if (primaryLearner) {
      for (const lp of primaryLearner.lessonProgress) {
        if (lp.completedAt) completedLessonSet.add(lp.lessonId);
      }
    }

    const journeysWithProgress = chapters.map(ch => {
      const totalLessons = ch.lessons.length;
      const completedCount = ch.lessons.filter(l => completedLessonSet.has(l.id)).length;
      const progressPercentage = totalLessons > 0
        ? Math.min(100, Math.round((completedCount / totalLessons) * 100))
        : 0;

      return {
        id: ch.id,
        title: ch.worldName,
        description: ch.theme,
        thumbnailUrl: null,
        totalEpisodes: totalLessons,
        completedEpisodesCount: completedCount,
        progressPercentage
      };
    });

    let linkedUser = null;
    if (parentLink) {
      linkedUser = parentLink.parentId === userId ? parentLink.teen : parentLink.parent;
    }

    const eligibleUserIds = [userId];
    if (linkedUser) {
      eligibleUserIds.push(linkedUser.id);
    }

    // Parallelize dependent calls
    const [completedCurriculumSessions, linkedEnrollmentsRaw] = await Promise.all([
      prisma.expertSessionSchedule.findMany({
        where: {
          userId: { in: eligibleUserIds },
          status: 'COMPLETED'
        }
      }),
      linkedUser
        ? prisma.programEnrollment.findMany({
          where: { userId: linkedUser.id },
          include: {
            program: true
          }
        })
        : Promise.resolve([])
    ]);

    // Map main user's enrollments with progress
    const programEnrollmentsWithProgress = user.programEnrollments.map(enr => {
      const total = (Array.isArray(enr.program.curriculum) ? enr.program.curriculum.length : 0) || 8;
      const completed = completedCurriculumSessions.filter(s => s.programId === enr.programId).length;
      const progressPercentage = total > 0 ? Math.round((completed / total) * 100) : 0;

      return {
        id: enr.id,
        status: enr.status,
        pricePaid: enr.pricePaid,
        createdAt: enr.createdAt,
        program: enr.program,
        completedSessionsCount: completed,
        totalSessions: total,
        progressPercentage
      };
    });

    // Map linked enrollments
    const linkedEnrollments = linkedEnrollmentsRaw.map(enr => {
      const total = (Array.isArray(enr.program.curriculum) ? enr.program.curriculum.length : 0) || 8;
      const completed = completedCurriculumSessions.filter(s => s.programId === enr.programId).length;
      const progressPercentage = total > 0 ? Math.round((completed / total) * 100) : 0;

      return {
        id: enr.id,
        status: enr.status,
        pricePaid: enr.pricePaid,
        createdAt: enr.createdAt,
        program: enr.program,
        completedSessionsCount: completed,
        totalSessions: total,
        progressPercentage
      };
    });

    const expertSessions = user.scheduledSessions.filter(
      (s: any) => s.programId === null && s.amount !== null && s.amount > 0
    );

    return {
      user: {
        id: user.id,
        phone: user.phone,
        email: user.email,
        role: user.role,
        accountStatus: user.accountStatus,
        createdAt: user.createdAt,
        peerOnboarding: user.peerOnboarding,
        onboardingStep: user.onboardingStep,
        onboardingCompletedAt: user.onboardingCompletedAt,
        birthMonth: user.birthMonth,
        birthYear: user.birthYear,
        ageAtSignup: user.ageAtSignup
      },
      profile: user.profile,
      peerApplication: user.peerApplication,
      programEnrollments: programEnrollmentsWithProgress,
      scheduledSessions: user.scheduledSessions,
      expertSessions,
      orders: user.orders,
      journeys: journeysWithProgress,
      enquiries,
      learners: learners.map(l => ({
        id: l.id,
        name: l.name,
        age: l.age,
        periodStatus: l.periodStatus,
        flowersCount: l.flowersCount,
        petalsCount: l.petalsCount,
        streakDays: l.streakDays,
        worries: l.worries,
        createdAt: l.createdAt
      })),
      linkedUser: null, // Family link feature discontinued; daughters are managed as LearnerProfiles
      linkedEnrollments,
      demoSessions
    };
  }

  static async updateUserStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED') {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error("User not found");
    return prisma.user.update({
      where: { id: userId },
      data: { accountStatus: status }
    });
  }

  static async cascadeDeleteUserData(userId: string, phone?: string | null, deleteUserRecord: boolean = true) {
    const safeDelete = async (name: string, fn: () => Promise<any>) => {
      try {
        await fn();
      } catch (err: any) {
        logger.warn({ userId, name, err: err.message }, "[ADMIN DELETE] Cascade delete step warning");
      }
    };

    // 1. Learner-related children
    const learners = await prisma.learnerProfile.findMany({ where: { parentId: userId }, select: { id: true } });
    const learnerIds = learners.map(l => l.id);
    if (learnerIds.length > 0) {
      await safeDelete("learnerLessonProgress", () => prisma.learnerLessonProgress.deleteMany({ where: { learnerId: { in: learnerIds } } }));
      await safeDelete("learnerActivityResult", () => prisma.learnerActivityResult.deleteMany({ where: { learnerId: { in: learnerIds } } }));
      await safeDelete("learnerCheckinAttempt", () => prisma.learnerCheckinAttempt.deleteMany({ where: { learnerId: { in: learnerIds } } }));
      await safeDelete("learnerBadgeAward", () => prisma.learnerBadgeAward.deleteMany({ where: { learnerId: { in: learnerIds } } }));
      await safeDelete("learnerPetalLedger", () => prisma.learnerPetalLedger.deleteMany({ where: { learnerId: { in: learnerIds } } }));
      await safeDelete("learnerJournalEntry", () => prisma.learnerJournalEntry.deleteMany({ where: { learnerId: { in: learnerIds } } }));
      await safeDelete("learnerProfile", () => prisma.learnerProfile.deleteMany({ where: { id: { in: learnerIds } } }));
    }

    // 2. Orders & OrderItems
    const orders = await prisma.order.findMany({ where: { userId }, select: { id: true } });
    const orderIds = orders.map(o => o.id);
    if (orderIds.length > 0) {
      await safeDelete("orderItem", () => prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } }));
      await safeDelete("order", () => prisma.order.deleteMany({ where: { id: { in: orderIds } } }));
    }

    // 3. Chat sessions & messages
    const chatSessions = await prisma.chatSession.findMany({ where: { userId }, select: { id: true } });
    const chatSessionIds = chatSessions.map(c => c.id);
    if (chatSessionIds.length > 0) {
      await safeDelete("chatMessage", () => prisma.chatMessage.deleteMany({ where: { sessionId: { in: chatSessionIds } } }));
      await safeDelete("chatSession", () => prisma.chatSession.deleteMany({ where: { id: { in: chatSessionIds } } }));
    }

    // 4. Expert sessions & messages
    const expertSessions = await prisma.expertChatSession.findMany({ where: { OR: [{ userId }, { expertId: userId }] }, select: { id: true } });
    const expertSessionIds = expertSessions.map(e => e.id);
    if (expertSessionIds.length > 0) {
      await safeDelete("expertChatMessage", () => prisma.expertChatMessage.deleteMany({ where: { sessionId: { in: expertSessionIds } } }));
      await safeDelete("expertChatSession", () => prisma.expertChatSession.deleteMany({ where: { id: { in: expertSessionIds } } }));
    }

    // 5. PeerLine sessions & messages
    const peerSessions = await prisma.peerLineSession.findMany({ where: { OR: [{ menteeId: userId }, { mentorId: userId }] }, select: { id: true } });
    const peerSessionIds = peerSessions.map(p => p.id);
    if (peerSessionIds.length > 0) {
      await safeDelete("peerLineMessage", () => prisma.peerLineMessage.deleteMany({ where: { sessionId: { in: peerSessionIds } } }));
      await safeDelete("peerLineSession", () => prisma.peerLineSession.deleteMany({ where: { id: { in: peerSessionIds } } }));
    }

    // 6. Community & Gamification
    await safeDelete("cycleLog", () => prisma.cycleLog.deleteMany({ where: { userId } }));
    await safeDelete("cycleRecord", () => prisma.cycleRecord.deleteMany({ where: { userId } }));
    await safeDelete("cycleProfile", () => prisma.cycleProfile.deleteMany({ where: { userId } }));
    await safeDelete("userDailyQuest", () => prisma.userDailyQuest.deleteMany({ where: { userId } }));
    await safeDelete("userBadgeProgress", () => prisma.userBadgeProgress.deleteMany({ where: { userId } }));
    await safeDelete("userBadge", () => prisma.userBadge.deleteMany({ where: { userId } }));
    await safeDelete("userWeeklyChallenge", () => prisma.userWeeklyChallenge.deleteMany({ where: { userId } }));
    await safeDelete("userInventory", () => prisma.userInventory.deleteMany({ where: { userId } }));
    await safeDelete("coinLedger", () => prisma.coinLedger.deleteMany({ where: { userId } }));
    await safeDelete("pointsLedger", () => prisma.pointsLedger.deleteMany({ where: { userId } }));
    await safeDelete("userLevel", () => prisma.userLevel.deleteMany({ where: { userId } }));
    await safeDelete("userStreak", () => prisma.userStreak.deleteMany({ where: { userId } }));
    await safeDelete("userMindfulActivity", () => prisma.userMindfulActivity.deleteMany({ where: { userId } }));
    await safeDelete("communityActivityLog", () => prisma.communityActivityLog.deleteMany({ where: { userId } }));
    await safeDelete("communityBookmark", () => prisma.communityBookmark.deleteMany({ where: { userId } }));
    await safeDelete("postReaction", () => prisma.postReaction.deleteMany({ where: { userId } }));
    await safeDelete("communityReply", () => prisma.communityReply.deleteMany({ where: { authorId: userId } }));
    await safeDelete("communityPost", () => prisma.communityPost.deleteMany({ where: { authorId: userId } }));
    await safeDelete("moderationAppeal", () => prisma.moderationAppeal.deleteMany({ where: { authorId: userId } }));
    await safeDelete("moderationLog", () => prisma.moderationLog.deleteMany({ where: { moderatorId: userId } }));

    // 7. Enrollments, Schedules & Subscriptions
    await safeDelete("subscription", () => prisma.subscription.deleteMany({ where: { userId } }));
    await safeDelete("expertSessionSchedule", () => prisma.expertSessionSchedule.deleteMany({ where: { OR: [{ userId }, { expertId: userId }] } }));
    await safeDelete("courseEnrollment", () => prisma.courseEnrollment.deleteMany({ where: { userId } }));
    await safeDelete("programEnrollment", () => prisma.programEnrollment.deleteMany({ where: { userId } }));
    await safeDelete("demoSession", () => prisma.demoSession.deleteMany({ where: { userId } }));
    await safeDelete("escalationEvent", () => prisma.escalationEvent.deleteMany({ where: { userId } }));
    await safeDelete("expertCalendarSettings", () => prisma.expertCalendarSettings.deleteMany({ where: { userId } }));

    // 8. Profiles, links & user settings
    await safeDelete("profile", () => prisma.profile.deleteMany({ where: { userId } }));
    await safeDelete("peerApplication", () => prisma.peerApplication.deleteMany({ where: { userId } }));
    await safeDelete("friendProfile", () => prisma.friendProfile.deleteMany({ where: { userId } }));
    await safeDelete("journalEntry", () => prisma.journalEntry.deleteMany({ where: { userId } }));
    await safeDelete("journalStreak", () => prisma.journalStreak.deleteMany({ where: { userId } }));
    await safeDelete("notificationHistory", () => prisma.notificationHistory.deleteMany({ where: { userId } }));
    await safeDelete("notificationPreferences", () => prisma.notificationPreferences.deleteMany({ where: { userId } }));
    await safeDelete("userAvatar", () => prisma.userAvatar.deleteMany({ where: { userId } }));
    await safeDelete("userSosPreference", () => prisma.userSosPreference.deleteMany({ where: { userId } }));
    await safeDelete("trustedContact", () => prisma.trustedContact.deleteMany({ where: { userId } }));
    await safeDelete("consentRequest", () => prisma.consentRequest.deleteMany({ where: { userId } }));
    await safeDelete("parentLink", () => prisma.parentLink.deleteMany({ where: { OR: [{ parentId: userId }, { teenId: userId }, { senderId: userId }] } }));
    await safeDelete("articleBookmark", () => prisma.articleBookmark.deleteMany({ where: { userId } }));
    await safeDelete("personalizationProfile", () => prisma.personalizationProfile.deleteMany({ where: { userId } }));
    await safeDelete("sosIncident", () => prisma.sosIncident.deleteMany({ where: { userId } }));

    // 9. Delete or reset the User record
    if (deleteUserRecord) {
      await prisma.user.delete({ where: { id: userId } });
    } else {
      await prisma.user.update({
        where: { id: userId },
        data: {
          accountStatus: "PENDING_SETUP",
          onboardingStep: 0,
          onboardingCompletedAt: null,
          parentPin: null,
          parentConsent: false,
        }
      });
    }

    // 10. Clean up Redis OTP keys if phone is known
    const phoneToClean = phone;
    if (phoneToClean) {
      try {
        await redis.del(`otp:${phoneToClean}`);
        const rawDigits = phoneToClean.replace(/\D/g, "");
        await redis.del(`otp:${rawDigits}`);
        if (phoneToClean.startsWith("+91")) {
          await redis.del(`otp:${phoneToClean.slice(3)}`);
        }
      } catch (err: any) {
        logger.warn({ phone: phoneToClean, err: err?.message }, "[ADMIN DELETE] Redis clean warning");
      }
    }
  }

  static async resetUserData(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true }
    });
    if (!user) throw new AppError("User not found", 404);

    await AdminService.cascadeDeleteUserData(userId, user.phone, false);
    return {
      success: true,
      message: "User data reset successfully. All profiles, progress, and orders cleared.",
      testOtp: "0000"
    };
  }

  static async deleteUser(userId: string, soft: boolean = false) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true }
    });
    if (!user) throw new AppError("User not found", 404);

    if (soft) {
      return prisma.user.update({
        where: { id: userId },
        data: { accountStatus: "DELETED" }
      });
    }

    await AdminService.cascadeDeleteUserData(userId, user.phone);
    return { success: true, message: "User deleted permanently and all associated data cleared." };
  }

  static async createTestUser(data: { phone: string; role?: string; overwriteIfExists?: boolean }) {
    const { phone, role = "PARENT", overwriteIfExists = true } = data;
    if (!phone) {
      throw new AppError("Phone number is required", 400);
    }

    const finalPhone = normalizePhone(phone);
    const pattern = /^\+(91\d{10}|1\d{10}|44\d{10,11}|65\d{8}|971\d{9}|61\d{9})$/;
    if (!pattern.test(finalPhone)) {
      throw new AppError("Invalid phone number pattern. Must be a valid 10-digit number.", 400);
    }

    const existing = await prisma.user.findUnique({
      where: { phone: finalPhone },
      select: { id: true, phone: true }
    });

    if (existing) {
      if (!overwriteIfExists) {
        throw new AppError(`User with phone ${finalPhone} already exists. Enable overwrite to reset.`, 409);
      }
      // Wipe all existing data completely
      await AdminService.cascadeDeleteUserData(existing.id, existing.phone);
    }

    // Create fresh user with completely empty / initial state (no profile, no learners, no enrollments)
    const user = await prisma.user.create({
      data: {
        phone: finalPhone,
        isTestNumber: true,
        role: (role as any) || "PARENT",
        accountStatus: "PENDING_SETUP",
        onboardingStep: 0,
        onboardingCompletedAt: null,
        parentPin: null,
        parentConsent: false,
      },
      include: {
        profile: true,
        learners: true,
        courseEnrollments: true,
      }
    });

    // Clean Redis cache
    try {
      await redis.del(`otp:${finalPhone}`);
      const rawDigits = finalPhone.replace(/\D/g, "");
      await redis.del(`otp:${rawDigits}`);
      if (finalPhone.startsWith("+91")) {
        await redis.del(`otp:${finalPhone.slice(3)}`);
      }
    } catch (err) {
      logger.warn({ err }, "Redis clean warning for test user");
    }

    return {
      success: true,
      message: "Fresh test user created successfully with no data.",
      user,
      testOtp: "0000"
    };
  }

  static async getNextTestPhone() {
    // Generate natural-looking 10-digit Indian numbers without continuous zeros (e.g. 9876543201..9876543299)
    for (let i = 1; i <= 9999; i++) {
      const candidateDigits = String(9876543200 + i);
      const candidateFull = `+91${candidateDigits}`;
      const exists = await prisma.user.findUnique({
        where: { phone: candidateFull },
        select: { id: true }
      });
      if (!exists) {
        return { suggestedPhone: candidateDigits, fullPhone: candidateFull };
      }
    }
    return { suggestedPhone: "9876543299", fullPhone: "+919876543299" };
  }

  static async approvePeerApplication(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { peerApplication: true, profile: true }
    });

    if (!user) throw new Error('User not found');
    if (!user.peerApplication) throw new Error('No peer application found for this user');

    // Update the application status
    await prisma.peerApplication.update({
      where: { userId },
      data: {
        status: 'approved',
        certificationStatus: 'certified',
        certifiedAt: new Date()
      }
    });

    // Update user role to PEER
    await prisma.user.update({
      where: { id: userId },
      data: { role: 'PEER' }
    });

    // Update profile status to certified mode
    if (user.profile) {
      await prisma.profile.update({
        where: { userId },
        data: { mentorStatus: 'certified', isAvailable: true }
      });
    }

    return { success: true, message: 'Peer application approved and user certified successfully' };
  }

  static async approveCertification(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { peerApplication: true, profile: true }
    });

    if (!user) throw new Error('User not found');
    if (!user.peerApplication) throw new Error('No peer application found for this user');
    if (user.peerApplication.certificationStatus !== 'submitted') {
      throw new Error('Assessment has not been submitted yet');
    }

    // Update certification status and generate ID
    const certificateId = `INF-PEER-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    await prisma.peerApplication.update({
      where: { userId },
      data: {
        certificationStatus: 'certified',
        certificateId,
        certifiedAt: new Date()
      }
    });

    // ALWAYS ensure role is upgraded to PEER on certification approval
    // This handles both new certifications and re-approvals for previously unapproved users
    await prisma.user.update({
      where: { id: userId },
      data: { role: 'PEER' }
    });

    if (user.profile) {
      await prisma.profile.update({
        where: { userId },
        data: { mentorStatus: 'certified', isAvailable: true }
      });
    }

    return {
      success: true,
      message: 'Certification approved. User is now a Peer Mentor.',
      certificateId
    };
  }

  static async unapproveAssessment(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { peerApplication: true, profile: true }
    });

    if (!user) throw new Error('User not found');
    if (!user.peerApplication) throw new Error('No peer application found');

    // 1. Revert certification to unapproved and RESET attempts/progress
    await prisma.peerApplication.update({
      where: { userId },
      data: {
        certificationStatus: 'unapproved',
        assessmentAttempts: 0,
        lastAttemptAt: null,
        lockUntil: null,
        completedEpisodes: [],
        trainingScore: null,
        trainingAnswers: Prisma.JsonNull,
        episodeAnswers: Prisma.JsonNull,
        scenarioResponses: []
      }
    });

    // 2. Downgrade role to PARENT if they were PEER
    if (user.role === 'PEER') {
      const targetRole = 'PARENT';
      await prisma.user.update({
        where: { id: userId },
        data: { role: targetRole }
      });
    }

    // 3. Update profile mentor status
    if (user.profile) {
      await prisma.profile.update({
        where: { userId },
        data: { mentorStatus: 'none', isAvailable: false }
      });
    }

    return { success: true, message: 'Assessment unapproved. User reverted to training status.' };
  }

  static async revokePeerStatus(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { peerApplication: true, profile: true }
    });

    if (!user) throw new Error('User not found');

    // 1. Revert application to pending & certification to pending_training
    if (user.peerApplication) {
      await prisma.peerApplication.update({
        where: { userId },
        data: {
          status: 'pending',
          certificationStatus: 'uncertified'
        }
      });
    }

    // 2. Downgrade role to PARENT
    if (user.role === 'PEER' || user.role === 'ADMIN' || user.role === 'EXPERT') { // ensure we just drop PEER role
      const targetRole = 'PARENT';
      await prisma.user.update({
        where: { id: userId },
        data: { role: targetRole }
      });
    }

    // 3. Reset profile mentor status
    if (user.profile) {
      await prisma.profile.update({
        where: { userId },
        data: { mentorStatus: 'none', isAvailable: false }
      });
    }

    return { success: true, message: 'Peer status completely revoked (Application pending, Certification pending, Role PARENT).' };
  }

  // Order Management
  static async getOrders(
    page: number = 1,
    limit: number = 25,
    filters?: {
      search?: string;
      dateFrom?: string;
      dateTo?: string;
      status?: string;
      paymentMethod?: string;
      paymentStatus?: string;
      isActive?: boolean;
      country?: string;
      fulfillmentType?: string;
    }
  ) {
    const skip = (page - 1) * limit;

    const andConditions: any[] = [];

    if (filters?.isActive !== undefined) {
      andConditions.push({ isActive: filters.isActive });
    }

    if (filters?.search) {
      const rawSearch = filters.search.trim();
      const strippedSearch = rawSearch.replace(/^ord[-_ ]?/i, '').trim();
      const searchTerms = Array.from(new Set([rawSearch, strippedSearch].filter(Boolean)));

      const orClauses: any[] = [];
      for (const term of searchTerms) {
        orClauses.push(
          { id: { contains: term, mode: 'insensitive' } },
          { guestName: { contains: term, mode: 'insensitive' } },
          { guestEmail: { contains: term, mode: 'insensitive' } },
          { guestPhone: { contains: term, mode: 'insensitive' } },
          { razorpayOrderId: { contains: term, mode: 'insensitive' } },
          { razorpayPaymentId: { contains: term, mode: 'insensitive' } },
          { paypalOrderId: { contains: term, mode: 'insensitive' } },
          { paypalCaptureId: { contains: term, mode: 'insensitive' } },
          { awbNumber: { contains: term, mode: 'insensitive' } },
          { user: { username: { contains: term, mode: 'insensitive' } } },
          { user: { phone: { contains: term, mode: 'insensitive' } } }
        );
      }
      andConditions.push({ OR: orClauses });
    }

    if (filters?.dateFrom || filters?.dateTo) {
      const dateCond: any = {};
      if (filters.dateFrom) {
        const [year, month, day] = filters.dateFrom.split('-').map(Number) as [number, number, number];
        const fromDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
        fromDate.setMinutes(fromDate.getMinutes() - 330); // Offset to 00:00:00 IST in UTC
        dateCond.gte = fromDate;
      }
      if (filters.dateTo) {
        const [year, month, day] = filters.dateTo.split('-').map(Number) as [number, number, number];
        const toDate = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
        toDate.setMinutes(toDate.getMinutes() - 330); // Offset to 23:59:59 IST in UTC
        dateCond.lte = toDate;
      }
      andConditions.push({ createdAt: dateCond });
    }

    if (filters?.paymentMethod && filters.paymentMethod !== 'ALL') {
      andConditions.push({ paymentMethod: filters.paymentMethod });
    }

    if (filters?.paymentStatus && filters.paymentStatus !== 'ALL') {
      andConditions.push({ paymentStatus: filters.paymentStatus });
    }

    if (filters?.fulfillmentType && filters.fulfillmentType !== 'ALL') {
      if (filters.fulfillmentType === 'DIGITAL') {
        andConditions.push({ hasPhysicalItems: false });
      } else if (filters.fulfillmentType === 'PHYSICAL') {
        andConditions.push({ hasPhysicalItems: true });
      }
    }

    if (filters?.status && filters.status !== 'ALL') {
      if (filters.status === 'FAILED') {
        andConditions.push({
          OR: [
            { orderStatus: 'FAILED' },
            { paymentStatus: 'FAILED' },
            {
              paymentMethod: 'ONLINE',
              paymentStatus: { not: 'COMPLETED' },
              razorpayPaymentId: null,
              paypalCaptureId: null,
              orderStatus: { not: 'CANCELLED' }
            }
          ]
        });
      } else {
        const statusCond: any = { orderStatus: filters.status };
        if (filters.status === 'PLACED') {
          // exclude FAILED logic: only exclude if online, unpaid, and neither razorpay nor paypal capture ID exists
          statusCond.NOT = {
            paymentMethod: 'ONLINE',
            paymentStatus: { not: 'COMPLETED' },
            razorpayPaymentId: null,
            paypalCaptureId: null
          };
        }
        andConditions.push(statusCond);
      }
    }

    if (filters?.country && filters.country !== 'ALL') {
      if (filters.country === 'IN') {
        andConditions.push({
          OR: [
            { country: 'IN' },
            { country: null },
            {
              NOT: [
                { country: { in: ['US', 'UK', 'GB'] } },
                { currency: { in: ['USD', 'GBP'] } },
                {
                  comments: {
                    path: ['country'],
                    equals: 'US'
                  }
                },
                {
                  comments: {
                    path: ['country'],
                    equals: 'UK'
                  }
                }
              ]
            }
          ]
        });
      } else if (filters.country === 'US') {
        andConditions.push({
          OR: [
            { country: 'US' },
            { currency: 'USD' },
            {
              comments: {
                path: ['country'],
                equals: 'US'
              }
            }
          ]
        });
      } else if (filters.country === 'UK' || filters.country === 'GB') {
        andConditions.push({
          OR: [
            { country: { in: ['UK', 'GB'] } },
            { currency: 'GBP' },
            {
              comments: {
                path: ['country'],
                equals: 'UK'
              }
            },
            {
              comments: {
                path: ['country'],
                equals: 'GB'
              }
            }
          ]
        });
      }
    }

    const where = andConditions.length > 0 ? { AND: andConditions } : {};

    const [orders, total, allMatchingOrders] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: limit,
        include: {
          items: {
            include: { product: true }
          },
          user: {
            select: { phone: true, username: true }
          }
        },
        orderBy: { createdAt: "desc" }
      }),
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        select: {
          totalAmount: true,
          orderStatus: true,
          paymentMethod: true,
          paymentStatus: true,
          razorpayPaymentId: true,
          paypalOrderId: true,
          paypalCaptureId: true,
          country: true,
          currency: true
        }
      })
    ]);

    let totalRevenue = 0;
    let onlineRevenue = 0;
    let codRevenue = 0;

    let onlineCount = 0;
    let codCount = 0;

    let placedCount = 0;
    let processingCount = 0;
    let onHoldCount = 0;
    let shippedCount = 0;
    let deliveredCount = 0;
    let failedCount = 0;
    let cancelledCount = 0;

    let activeOrdersCount = 0;
    for (const o of allMatchingOrders) {
      const amount = Number(o.totalAmount) || 0;
      totalRevenue += amount;

      const isPaidOnline = o.paymentMethod === 'ONLINE' && (o.paymentStatus === 'COMPLETED' || !!o.razorpayPaymentId || !!o.paypalCaptureId);
      if (isPaidOnline) {
        onlineCount++;
        onlineRevenue += amount;
      } else if (o.paymentMethod === 'COD') {
        codCount++;
        codRevenue += amount;
      }

      const isFailed = (o.paymentMethod === 'ONLINE' && o.paymentStatus !== 'COMPLETED' && !o.razorpayPaymentId && !o.paypalCaptureId && o.orderStatus !== 'CANCELLED') || (o as any).orderStatus === 'FAILED' || o.paymentStatus === 'FAILED';
      const isCancelled = o.orderStatus === 'CANCELLED';

      if (isFailed) {
        failedCount++;
      } else if (o.orderStatus === 'PLACED') {
        placedCount++;
      } else if (o.orderStatus === 'PROCESSING') {
        processingCount++;
      } else if (o.orderStatus === 'ON_HOLD') {
        onHoldCount++;
      } else if (o.orderStatus === 'SHIPPED') {
        shippedCount++;
      } else if (o.orderStatus === 'DELIVERED') {
        deliveredCount++;
      } else if (o.orderStatus === 'CANCELLED') {
        cancelledCount++;
      }

      if (!isFailed && !isCancelled) {
        activeOrdersCount++;
      }
    }

    return {
      orders,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit)
      },
      stats: {
        totalOrders: activeOrdersCount,
        totalRevenue,
        onlineRevenue,
        codRevenue,
        onlineCount,
        codCount,
        placedCount,
        processingCount,
        onHoldCount,
        shippedCount,
        deliveredCount,
        failedCount,
        cancelledCount
      }
    };
  }

  static async getOrderById(id: string) {
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: {
          include: { product: true }
        },
        user: true
      }
    });

    return order;
  }

  static async updateOrderStatus(id: string, status: any, awbNumber?: string) {
    return ShopService.updateStatus(id, status, awbNumber);
  }

  static async updateOrderAwb(id: string, awbNumber: string) {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new Error("Order not found");
    return prisma.order.update({
      where: { id },
      data: { awbNumber }
    });
  }

  static async updateOrderActiveStatus(id: string, isActive: boolean) {
    return prisma.order.update({
      where: { id },
      data: { isActive }
    });
  }

  static async addOrderComment(id: string, text: string) {
    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new Error("Order not found");

    let comments: any = order.comments;
    const newComment = { text, createdAt: new Date().toISOString() };

    if (comments && typeof comments === "object" && !Array.isArray(comments)) {
      const adminComments = Array.isArray(comments.adminComments) ? comments.adminComments : [];
      adminComments.push(newComment);
      comments = {
        ...comments,
        adminComments
      };
    } else {
      const adminComments = Array.isArray(comments) ? comments : [];
      adminComments.push(newComment);
      comments = adminComments;
    }

    return prisma.order.update({
      where: { id },
      data: { comments }
    });
  }

  static async convertToCod(orderId: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new Error("Order not found");
    if (order.paymentStatus === 'COMPLETED') throw new Error("Order is already paid");

    return prisma.order.update({
      where: { id: orderId },
      data: {
        paymentMethod: 'COD',
        paymentStatus: 'PENDING',
        orderStatus: 'PLACED'
      }
    });
  }

  static async verifyManualPayment(orderId: string, transactionId: string) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { product: true } } }
    });

    if (!order) throw new AppError("Order not found", 404);
    if (order.paymentStatus === 'COMPLETED') throw new AppError("Order is already paid", 400);

    const isPaypalOrder = !!order.paypalOrderId || order.country === 'US' || order.country === 'UK' || order.country === 'GB' || order.currency === 'USD' || order.currency === 'GBP';
    const isRazorpayTxn = transactionId.startsWith('pay_');

    if (isPaypalOrder && !isRazorpayTxn) {
      const pOrderId = order.paypalOrderId || transactionId;
      try {
        const completedOrder = await ShopService.capturePaypalOrder(pOrderId);
        return completedOrder;
      } catch (paypalErr: any) {
        logger.warn({ paypalErr: paypalErr.message, orderId }, "[ADMIN] PayPal capture failed, updating to completed directly");
        return await prisma.order.update({
          where: { id: orderId },
          data: {
            paymentStatus: 'COMPLETED',
            paymentMethod: 'ONLINE',
            paypalCaptureId: transactionId,
            orderStatus: 'PLACED'
          }
        });
      }
    }

    try {
      const payment = await razorpay.payments.fetch(transactionId);

      // Security Check 1: Ensure payment ID is not already used by another order
      const existingOrderWithPayment = await prisma.order.findFirst({
        where: { razorpayPaymentId: transactionId }
      });

      if (existingOrderWithPayment && existingOrderWithPayment.id !== orderId) {
        throw new AppError("Security Error: This payment ID is already associated with another order.", 400);
      }

      // Security Check 2: Ensure payment belongs to the correct Razorpay order (if applicable)
      if (order.razorpayOrderId && payment.order_id && payment.order_id !== order.razorpayOrderId) {
        throw new AppError("Security Error: This payment ID belongs to a different Razorpay order.", 400);
      }

      if (payment.status !== 'captured') {
        throw new AppError(`Payment is not captured. Current status: ${payment.status}`, 400);
      }

      const expectedAmount = Math.round(order.totalAmount * 100);
      if (Number(payment.amount) < expectedAmount) {
        throw new AppError(`Payment amount mismatch. Expected at least ₹${order.totalAmount}, but got ₹${(Number(payment.amount) / 100).toFixed(2)}`, 400);
      }

      let userId = order.userId;
      if (!userId && order.guestPhone) {
        const normalized = normalizePhone(order.guestPhone);
        let user = await prisma.user.findUnique({ where: { phone: normalized } });
        if (!user) {
          user = await prisma.user.create({
            data: {
              phone: normalized,
              accountStatus: "PENDING_SETUP",
              onboardingStep: 1,
              role: "PARENT",
              profile: {
                create: {
                  displayName: order.guestName || "Parent",
                  totalPoints: 0,
                }
              }
            }
          });
        }
        userId = user.id;
      }

      const updatedOrder = await prisma.order.update({
        where: { id: orderId },
        data: {
          paymentStatus: 'COMPLETED',
          paymentMethod: 'ONLINE',
          razorpayPaymentId: transactionId,
          userId: userId || undefined,
        },
      });

      if (userId) {
        for (const item of order.items) {
          const book = item.product as any;
          if (!book) continue;
          const isProg = book.id.endsWith("-private") || book.id.endsWith("-group");
          if (isProg) {
            const programTitle = book.id.split("-")[0].toUpperCase();
            const program = await prisma.program.findFirst({
              where: { title: { equals: programTitle, mode: "insensitive" } }
            });
            if (program) {
              const type = (item.product as any).id.endsWith("-private") ? "PRIVATE" : "GROUP";
              const existingEnrollment = await prisma.programEnrollment.findUnique({
                where: {
                  userId_programId: { userId, programId: program.id }
                }
              });
              if (!existingEnrollment) {
                await prisma.programEnrollment.create({
                  data: {
                    userId,
                    programId: program.id,
                    pricePaid: item.price,
                    status: "ACTIVE",
                    guestName: order.guestName,
                    guestEmail: order.guestEmail,
                  }
                });
              }
            }
          }
        }
      }

      return updatedOrder;
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      throw new AppError(`Razorpay Verification Failed: ${error.message || 'Invalid Transaction ID'}`, 400);
    }
  }

  // Book Management
  static async getBooks() {
    const books = await prisma.product.findMany({
      where: {
        NOT: [
          { id: { endsWith: "-private" } },
          { id: { endsWith: "-group" } }
        ]
      },
      orderBy: { createdAt: "desc" }
    });
    const coupon = await prisma.discountCoupon.findFirst({
      orderBy: { createdAt: "desc" },
    });
    return books.map(book => ({ ...book, coupon }));
  }

  static async getBook(id: string) {
    const book = await prisma.product.findUnique({
      where: { id },
    });
    if (!book) return null;
    const coupon = await prisma.discountCoupon.findFirst({
      orderBy: { createdAt: "desc" },
    });
    return { ...book, coupon };
  }

  static async createBook(data: any) {
    const { promo, id, createdAt, updatedAt, coupon, couponId, orderItems, ...bookData } = data;

    // Ensure numeric types for pricing and inventory fields
    if (bookData.price !== undefined && bookData.price !== null) bookData.price = Number(bookData.price);
    if (bookData.mrp !== undefined) bookData.mrp = bookData.mrp === '' || bookData.mrp === null ? null : Number(bookData.mrp);
    if (bookData.totalPages !== undefined) bookData.totalPages = bookData.totalPages === '' || bookData.totalPages === null ? null : Number(bookData.totalPages);
    if (bookData.priceUS !== undefined) bookData.priceUS = bookData.priceUS === '' || bookData.priceUS === null ? null : Number(bookData.priceUS);
    if (bookData.priceUK !== undefined) bookData.priceUK = bookData.priceUK === '' || bookData.priceUK === null ? null : Number(bookData.priceUK);
    if (bookData.shippingIN !== undefined) bookData.shippingIN = Number(bookData.shippingIN);
    if (bookData.shippingUS !== undefined) bookData.shippingUS = Number(bookData.shippingUS);
    if (bookData.shippingUK !== undefined) bookData.shippingUK = Number(bookData.shippingUK);
    if (bookData.codChargeIN !== undefined) bookData.codChargeIN = Number(bookData.codChargeIN);
    if (bookData.stock !== undefined) bookData.stock = Number(bookData.stock);
    if (bookData.slug !== undefined && bookData.slug !== null) {
      const cleanSlug = typeof bookData.slug === 'string' ? bookData.slug.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '') : '';
      bookData.slug = cleanSlug || (bookData.title ? bookData.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : null);
    } else if (bookData.title) {
      bookData.slug = bookData.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    }

    const allowedFields = [
      'slug', 'title', 'subtitle', 'description', 'type', 'format', 'author',
      'ageRange', 'totalPages', 'price', 'mrp', 'imageUrl', 'stock', 'isActive',
      'courseId', 'landingPageUrl', 'highlights', 'bundleItems',
      'priceUS', 'priceUK', 'shippingIN', 'shippingUS', 'shippingUK', 'codChargeIN'
    ];
    const sanitizedData: any = {};
    if (id) sanitizedData.id = id;
    for (const key of allowedFields) {
      if (key in bookData) {
        sanitizedData[key] = bookData[key];
      }
    }

    const book = await prisma.product.create({
      data: sanitizedData
    });

    if (promo) {
      await prisma.discountCoupon.upsert({
        where: { code: promo.code },
        create: {
          code: promo.code,
          type: promo.type,
          value: promo.value,
          minOrderAmount: promo.minOrderAmount ?? 0,
          maxDiscount: promo.maxDiscount,
          expiryDate: promo.expiryDate ? new Date(promo.expiryDate) : null,
          usageLimit: promo.usageLimit ?? 100,
          isActive: promo.isActive ?? true,
        },
        update: {
          type: promo.type,
          value: promo.value,
          minOrderAmount: promo.minOrderAmount ?? 0,
          maxDiscount: promo.maxDiscount,
          expiryDate: promo.expiryDate ? new Date(promo.expiryDate) : null,
          usageLimit: promo.usageLimit ?? 100,
          isActive: promo.isActive ?? true,
        }
      });
    }

    const latestCoupon = await prisma.discountCoupon.findFirst({
      orderBy: { createdAt: "desc" }
    });

    invalidateShopCache();
    return { ...book, coupon: latestCoupon };
  }

  static async updateBook(id: string, data: any) {
    const { promo, id: _, createdAt, updatedAt, coupon, couponId, orderItems, ...bookData } = data;

    // Ensure numeric types for pricing and inventory fields
    if (bookData.price !== undefined && bookData.price !== null) bookData.price = Number(bookData.price);
    if (bookData.mrp !== undefined) bookData.mrp = bookData.mrp === '' || bookData.mrp === null ? null : Number(bookData.mrp);
    if (bookData.totalPages !== undefined) bookData.totalPages = bookData.totalPages === '' || bookData.totalPages === null ? null : Number(bookData.totalPages);
    if (bookData.priceUS !== undefined) bookData.priceUS = bookData.priceUS === '' || bookData.priceUS === null ? null : Number(bookData.priceUS);
    if (bookData.priceUK !== undefined) bookData.priceUK = bookData.priceUK === '' || bookData.priceUK === null ? null : Number(bookData.priceUK);
    if (bookData.shippingIN !== undefined) bookData.shippingIN = Number(bookData.shippingIN);
    if (bookData.shippingUS !== undefined) bookData.shippingUS = Number(bookData.shippingUS);
    if (bookData.shippingUK !== undefined) bookData.shippingUK = Number(bookData.shippingUK);
    if (bookData.codChargeIN !== undefined) bookData.codChargeIN = Number(bookData.codChargeIN);
    if (bookData.stock !== undefined) bookData.stock = Number(bookData.stock);
    if (bookData.slug !== undefined && bookData.slug !== null) {
      const cleanSlug = typeof bookData.slug === 'string' ? bookData.slug.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '') : '';
      bookData.slug = cleanSlug || (bookData.title ? bookData.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : null);
    } else if (bookData.title) {
      bookData.slug = bookData.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    }

    const allowedFields = [
      'slug', 'title', 'subtitle', 'description', 'type', 'format', 'author',
      'ageRange', 'totalPages', 'price', 'mrp', 'imageUrl', 'stock', 'isActive',
      'courseId', 'landingPageUrl', 'highlights', 'bundleItems',
      'priceUS', 'priceUK', 'shippingIN', 'shippingUS', 'shippingUK', 'codChargeIN'
    ];
    const sanitizedData: any = {};
    for (const key of allowedFields) {
      if (key in bookData) {
        sanitizedData[key] = bookData[key];
      }
    }

    const book = await prisma.product.update({
      where: { id },
      data: sanitizedData
    });

    if (promo === null) {
      // Deactivate all coupons
      await prisma.discountCoupon.updateMany({
        data: { isActive: false }
      });
    } else if (promo) {
      await prisma.discountCoupon.upsert({
        where: { code: promo.code },
        create: {
          code: promo.code,
          type: promo.type,
          value: promo.value,
          minOrderAmount: promo.minOrderAmount ?? 0,
          maxDiscount: promo.maxDiscount,
          expiryDate: promo.expiryDate ? new Date(promo.expiryDate) : null,
          usageLimit: promo.usageLimit ?? 100,
          isActive: promo.isActive ?? true,
        },
        update: {
          type: promo.type,
          value: promo.value,
          minOrderAmount: promo.minOrderAmount ?? 0,
          maxDiscount: promo.maxDiscount,
          expiryDate: promo.expiryDate ? new Date(promo.expiryDate) : null,
          usageLimit: promo.usageLimit ?? 100,
          isActive: promo.isActive ?? true,
        }
      });
    }

    const latestCoupon = await prisma.discountCoupon.findFirst({
      orderBy: { createdAt: "desc" }
    });

    invalidateShopCache();
    return { ...book, coupon: latestCoupon };
  }

  static async deleteBook(id: string) {
    invalidateShopCache();
    return prisma.product.delete({ where: { id } });
  }

  // Circle Management
  static async getCircles() {
    return prisma.communityCircle.findMany({
      include: {
        moderators: {
          include: { profile: true }
        },
        _count: {
          select: { members: true }
        }
      },
      orderBy: { sortOrder: "asc" }
    });
  }

  static async createCircle(data: any) {
    const { moderatorIds, ...rest } = data;
    return prisma.communityCircle.create({
      data: {
        ...rest,
        moderators: moderatorIds ? {
          connect: moderatorIds.map((id: string) => ({ id }))
        } : undefined
      }
    });
  }

  static async updateCircle(id: string, data: any) {
    const { moderatorIds, ...rest } = data;
    return prisma.communityCircle.update({
      where: { id },
      data: {
        ...rest,
        moderators: moderatorIds ? {
          set: moderatorIds.map((id: string) => ({ id }))
        } : undefined
      }
    });
  }

  static async deleteCircle(id: string) {
    return prisma.communityCircle.delete({ where: { id } });
  }

  // Enquiry Management
  static async getEnquiries() {
    return prisma.enquiry.findMany({
      orderBy: { createdAt: "desc" }
    });
  }

  static async getNewsletterSubscribers() {
    return prisma.newsletterSubscription.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  static async deleteNewsletterSubscriber(id: string) {
    return prisma.newsletterSubscription.delete({ where: { id } });
  }

  static async getEnquiryById(id: string) {
    return prisma.enquiry.findUnique({
      where: { id }
    });
  }

  static async updateEnquiry(id: string, data: { status?: string; followUpAt?: string | null }) {
    return prisma.enquiry.update({
      where: { id },
      data: {
        status: data.status,
        followUpAt: data.followUpAt === undefined
          ? undefined
          : data.followUpAt === null
            ? null
            : new Date(data.followUpAt),
      },
    });
  }

  // Expert Management
  static async getExperts() {
    return prisma.user.findMany({
      where: { role: "EXPERT" },
      include: { profile: true },
      orderBy: { createdAt: "desc" }
    });
  }

  static async createExpert(data: any) {
    const { email, phone, displayName, specialisation, consultationPrice, bio, isTestNumber } = data;
    const finalPhone = normalizePhone(phone);
    const emailVal = email && email.trim() !== '' ? email.trim() : null;

    // Generate default password and hash it
    const defaultPassword = "Expert@123";
    const hashedPassword = await bcrypt.hash(defaultPassword, 10);

    // Check for existing user
    if (emailVal) {
      const existingEmail = await prisma.user.findFirst({ where: { email: emailVal } });
      if (existingEmail) throw new Error('An account with this email already exists.');
    }
    if (finalPhone) {
      const existingPhone = await prisma.user.findFirst({ where: { phone: finalPhone } });
      if (existingPhone) throw new Error('An account with this phone number already exists.');
    }

    // Create base user and profile in transaction
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: emailVal,
          phone: finalPhone || `expert-${Date.now()}`,
          password: hashedPassword,
          role: "EXPERT",
          accountStatus: "ACTIVE",
          username: emailVal || finalPhone || `expert-${Date.now()}`,
          isTestNumber: isTestNumber === true || isTestNumber === 'true'
        }
      });

      await tx.profile.create({
        data: {
          userId: user.id,
          displayName,
          specialisation,
          consultationPrice: consultationPrice ? parseFloat(consultationPrice) : 500,
          bio: bio || "Expert Consultant",
          ...(data.avatarUrl && { avatarUrl: data.avatarUrl })
        }
      });

      return tx.user.findUnique({
        where: { id: user.id },
        include: { profile: true }
      });
    });
  }

  static async updateExpert(id: string, data: any) {
    const { email, phone, displayName, specialisation, consultationPrice, bio, isTestNumber } = data;
    const finalPhone = phone ? normalizePhone(phone) : undefined;
    const emailVal = email !== undefined ? (email && email.trim() !== '' ? email.trim() : null) : undefined;

    // Check for existing user
    if (emailVal) {
      const existingEmail = await prisma.user.findFirst({ where: { email: emailVal, id: { not: id } } });
      if (existingEmail) throw new Error('An account with this email already exists.');
    }
    if (finalPhone) {
      const existingPhone = await prisma.user.findFirst({ where: { phone: finalPhone, id: { not: id } } });
      if (existingPhone) throw new Error('An account with this phone number already exists.');
    }

    return prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({ where: { id } });
      const currentPhone = finalPhone || existingUser?.phone;
      const targetUsername = emailVal !== undefined ? (emailVal || currentPhone) : undefined;

      // Update User
      await tx.user.update({
        where: { id },
        data: {
          ...(emailVal !== undefined && { email: emailVal }),
          ...(targetUsername !== undefined && { username: targetUsername }),
          ...(finalPhone && { phone: finalPhone }),
          ...(isTestNumber !== undefined && { isTestNumber: isTestNumber === true || isTestNumber === 'true' })
        }
      });

      // Update Profile
      await tx.profile.update({
        where: { userId: id },
        data: {
          ...(displayName && { displayName }),
          ...(specialisation && { specialisation }),
          ...(consultationPrice && { consultationPrice: parseFloat(consultationPrice) }),
          ...(bio && { bio }),
          ...(data.avatarUrl && { avatarUrl: data.avatarUrl })
        }
      });

      return tx.user.findUnique({
        where: { id },
        include: { profile: true }
      });
    });
  }

  static async deleteExpert(id: string) {
    // Delete user. Because profile has onDelete: Cascade, it's removed too.
    return prisma.user.delete({
      where: { id }
    });
  }

  // Expert Session Schedule Management
  static async getExpertSessions() {
    return prisma.expertSessionSchedule.findMany({
      include: {
        user: {
          select: {
            id: true,
            username: true,
            role: true,
            profile: { select: { displayName: true } }
          }
        },
        expert: {
          select: {
            id: true,
            username: true,
            profile: { select: { displayName: true, specialisation: true, consultationPrice: true } }
          }
        },
        program: {
          select: { id: true, title: true }
        }
      },
      orderBy: { scheduledAt: "desc" }
    });
  }

  static async updateSessionMeetLink(id: string, meetLink: string) {
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id } });
    if (!session) throw new Error("Session not found");
    const updated = await prisma.expertSessionSchedule.update({
      where: { id },
      data: { meetLink }
    });

    try {
      const { SessionNotificationService } = await import("../programs/session-notification.service.js");
      await SessionNotificationService.notifySessionScheduled(updated.id, "scheduled");
    } catch (err) {
      console.error("Failed to send notifications for session meet link update:", err);
    }

    return updated;
  }

  static async updateSessionStatus(id: string, status: string) {
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id } });
    if (!session) throw new Error("Session not found");
    return prisma.expertSessionSchedule.update({
      where: { id },
      data: { status }
    });
  }

  static async rescheduleSession(id: string, scheduledAt: string) {
    const session = await prisma.expertSessionSchedule.findUnique({ where: { id } });
    if (!session) throw new Error("Session not found");
    const updated = await prisma.expertSessionSchedule.update({
      where: { id },
      data: {
        scheduledAt: new Date(scheduledAt),
        status: "RESCHEDULED"
      }
    });

    try {
      const { notifyProgramSessionEvent } = await import("../expert/expert.service.js");
      await notifyProgramSessionEvent(updated.id, "rescheduled");
    } catch (err) {
      console.error("Failed to send notifications for admin rescheduled session:", err);
    }

    return updated;
  }
}
