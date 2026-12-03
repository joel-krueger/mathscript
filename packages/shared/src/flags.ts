import { z } from 'zod';
import type { PromptPartJson } from './worksheets/api.js';

// T10.4: teacher flags. A flag is raised when a student keeps struggling with a skill after its
// lesson (see mastery/struggle). Teachers acknowledge ("I've seen it") and then resolve it.

export type FlagStatus = 'open' | 'acknowledged' | 'resolved';

/** `unresolved` (the default) is open and acknowledged together: the inbox. */
export const flagListQuerySchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved', 'unresolved']).default('unresolved'),
});
export type FlagListQuery = z.input<typeof flagListQuerySchema>;

export const resolveFlagSchema = z.object({
  note: z
    .string()
    .trim()
    .max(1000, 'Keep the note under 1000 characters')
    .optional()
    .transform((s) => s || undefined),
});
export type ResolveFlagInput = z.input<typeof resolveFlagSchema>;

/** A wrong answer, next to the right one, so the teacher can see the mistake pattern. */
export interface FlagWrongAnswer {
  prompt: PromptPartJson[];
  /** What the student typed; null for a paper result marked wrong. */
  response: string | null;
  correctAnswer: string;
  source: 'interactive' | 'paper';
  createdAt: string;
}

export interface TeacherFlag {
  id: string;
  status: FlagStatus;
  reason: string;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: { displayName: string } | null;
  student: { id: string; firstName: string; lastInitial: string };
  skill: { id: string; name: string };
  /** The class (of the teacher's) the student is in now. */
  class: { id: string; name: string };
  /** The latest wrong answers on this skill, newest first (at most 5). */
  recentWrong: FlagWrongAnswer[];
}

/** GET /api/flags and GET /api/classes/:id/flags (newest first). */
export interface FlagsResponse {
  flags: TeacherFlag[];
}

/** POST /api/flags/:id/acknowledge and /resolve */
export interface FlagResponse {
  flag: TeacherFlag;
}
