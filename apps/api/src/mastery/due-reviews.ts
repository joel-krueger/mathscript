import { startOfNextLocalDay } from '@mathscript/shared';
import type { PrismaClient } from '../db.js';

// Due reviews (T6.7): mastered skills whose next review falls on or before today, in the
// class's time zone, most overdue first. Skills no longer active are skipped.

export interface DueReview {
  skillId: string;
  slug: string;
  nextReviewAt: Date;
  reviewIntervalDays: number | null;
  masteryScore: number;
}

export async function getDueReviews(
  db: PrismaClient,
  studentId: string,
  now: Date,
  limit: number,
  timeZone = 'UTC',
): Promise<DueReview[]> {
  const rows = await db.studentSkillState.findMany({
    where: {
      studentId,
      status: 'mastered',
      nextReviewAt: { lt: startOfNextLocalDay(now, timeZone) },
      skill: { status: 'active' },
    },
    orderBy: [{ nextReviewAt: 'asc' }, { skillId: 'asc' }],
    take: limit,
    select: {
      skillId: true,
      nextReviewAt: true,
      reviewIntervalDays: true,
      masteryScore: true,
      skill: { select: { slug: true } },
    },
  });
  return rows.map((r) => ({
    skillId: r.skillId,
    slug: r.skill.slug,
    nextReviewAt: r.nextReviewAt!,
    reviewIntervalDays: r.reviewIntervalDays,
    masteryScore: r.masteryScore,
  }));
}
