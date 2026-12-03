import { z } from 'zod';
import type { MasteryStatus } from './mastery/state.js';
import type { WorksheetMode, WorksheetSource } from './worksheets/api.js';

// Phase 11: progress reports and dashboards.

/** A skill's status as reports show it: the mastery status, or `flagged` while a flag is open. */
export type ProgressStatus = MasteryStatus | 'flagged';

export const PROGRESS_STATUSES: readonly ProgressStatus[] = [
  'not_started',
  'learning',
  'mastered',
  'needs_review',
  'flagged',
];

const grade = z.coerce.number().int().min(0).max(8);

/**
 * GET /api/students/:id/progress. Without `grade`: the student's grade level plus every skill
 * they have practiced in other grades. With `grade`: every skill of that grade (the skill map).
 */
export const progressQuerySchema = z.object({ grade: grade.optional() });

export interface SkillProgress {
  id: string;
  slug: string;
  name: string;
  grade: number;
  standardCode: string;
  /** Catalog status: pending skills have no practice problems yet. */
  available: boolean;
  status: ProgressStatus;
  /** 0–1. */
  masteryScore: number;
  attempts: number;
  correct: number;
  /** correct / attempts, or null before the first attempt. */
  accuracy: number | null;
  lastPracticedAt: string | null;
  masteredAt: string | null;
}

export interface ProgressDomain {
  grade: number;
  name: string;
  skills: SkillProgress[];
}

export interface ProgressSummary {
  mastered: number;
  learning: number;
  needsReview: number;
  flagged: number;
  notStarted: number;
  attempts: number;
  correct: number;
  accuracy: number | null;
  lastPracticedAt: string | null;
}

export interface StudentProgressResponse {
  student: { id: string; firstName: string; lastInitial: string; gradeLevel: number };
  /** The grade asked for, or null for the default view. */
  grade: number | null;
  /** Counts over the skills listed in `domains`. */
  summary: ProgressSummary;
  domains: ProgressDomain[];
}

/** GET /api/students/:id/activity */
export const activityQuerySchema = z.object({
  /** The last worksheet id of the previous page. */
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  weeks: z.coerce.number().int().min(1).max(52).default(12),
});

export interface ActivityWorksheet {
  id: string;
  completedAt: string;
  mode: WorksheetMode;
  source: WorksheetSource;
  /** Home practice a parent made, or work assigned by a teacher. */
  assignedBy: 'teacher' | 'parent' | 'student';
  skills: string[];
  correct: number;
  total: number;
}

export interface ActivityWeek {
  /** Monday of the week, "YYYY-MM-DD", in the student's class time zone. */
  weekStart: string;
  problems: number;
  correct: number;
}

export interface StudentActivityResponse {
  worksheets: ActivityWorksheet[];
  /** Pass as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
  /** Oldest first, one entry per week (empty weeks included), ending with this week. */
  weeks: ActivityWeek[];
  timeZone: string;
}

/** GET /api/classes/:id/overview */
export const overviewQuerySchema = z.object({
  grade: grade.optional(),
  domain: z.string().trim().min(1).max(200).optional(),
});

export interface OverviewSkill {
  id: string;
  name: string;
  grade: number;
  domain: string;
  standardCode: string;
}

export interface ClassOverviewResponse {
  grade: number;
  domain: string | null;
  /** Domains of that grade, for the filter. */
  domains: string[];
  students: { id: string; firstName: string; lastInitial: string }[];
  skills: OverviewSkill[];
  /** statuses[studentIndex][skillIndex]. */
  statuses: ProgressStatus[][];
}

/** GET /api/classes/:id/dashboard (assignments come from GET /api/classes/:id/worksheets). */
export interface ClassDashboardResponse {
  timeZone: string;
  /** Current students with no answer in the last 7 days (by the class's calendar). */
  inactive: {
    id: string;
    firstName: string;
    lastInitial: string;
    lastPracticedAt: string | null;
  }[];
  /** Skills the class finds hardest: lowest accuracy over the last 30 days (≥ 2 students, ≥ 5 answers). */
  weakestSkills: {
    id: string;
    name: string;
    students: number;
    attempts: number;
    accuracy: number;
  }[];
  openFlags: number;
}
