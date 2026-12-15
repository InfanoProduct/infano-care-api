import type { prisma } from '../../db/client.js';

// Resolve exactly one learner, or a linked teen. A parent session never
// needs a diary, cycle, check-in answer or private activity to render this view.
export async function progressReport(db: Pick<typeof prisma,
  'learnerProfile' | 'parentLink' | 'learnerLessonProgress' | 'programEnrollment' |
  'expertSessionSchedule' | 'notificationHistory'>, parentId: string, subjectId: string) {
  if (!parentId || !subjectId) throw new Error('Learner profile not found');
  const learner = await db.learnerProfile.findFirst({
    where: { id: subjectId, parentId },
    select: { id: true, name: true },
  });
  const link = learner ? null : await db.parentLink.findFirst({
    where: { parentId, teenId: subjectId, status: 'LINKED' },
    select: { teen: { select: { profile: { select: { displayName: true, avatarUrl: true } } } } },
  });
  if (!learner && !link?.teen) throw new Error('Learner profile not found');

  const [lessons, programs, sessions, nextSession, recentCrisisAlert] = await Promise.all([
    learner ? db.learnerLessonProgress.findMany({
      where: { learnerId: learner.id, completedAt: { not: null } },
      select: { lesson: { select: { title: true, chapter: { select: { worldName: true } } } } },
      orderBy: { completedAt: 'desc' },
    }) : [],
    db.programEnrollment.findMany({
      where: { userId: parentId, status: 'ACTIVE', program: { isActive: true } },
      select: { program: { select: { title: true } } },
    }),
    db.expertSessionSchedule.count({ where: { userId: parentId, status: 'COMPLETED' } }),
    db.expertSessionSchedule.findFirst({
      where: { userId: parentId, scheduledAt: { gte: new Date() }, status: { in: ['SCHEDULED', 'RESCHEDULED'] } },
      orderBy: { scheduledAt: 'asc' },
      select: { scheduledAt: true, status: true },
    }),
    // Keep the existing parent-addressed safety alert separate from progress.
    db.notificationHistory.findFirst({
      where: { userId: parentId, type: 'CRISIS_ALERT', sentAt: { gte: new Date(Date.now() - 7 * 86400000) } },
      orderBy: { sentAt: 'desc' },
      select: { title: true, body: true, sentAt: true },
    }),
  ]);
  return {
    learnerId: learner?.id ?? null,
    teenId: link ? subjectId : null,
    displayName: learner?.name ?? link?.teen?.profile?.displayName ?? 'Learner',
    avatarUrl: link?.teen?.profile?.avatarUrl ?? null,
    journeyData: {
      activeJourneyTitle: lessons[0]?.lesson.chapter.worldName ?? null,
      activeEpisodeTitle: lessons[0]?.lesson.title ?? null,
      completedNodesCount: lessons.length,
    },
    programData: {
      enrolledPrograms: [...new Set(programs.map(p => p.program.title))],
      totalCompletedSessions: sessions,
      nextSession,
    },
    recentCrisisAlert,
  };
}
