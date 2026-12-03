import { z } from 'zod';

// Worksheet request schemas and response types (Phase 7). Messages are shown to users as-is.

export const WORKSHEET_MAX_ITEMS = 30;
export const WORKSHEET_MAX_SKILLS = 20;
export const RESPONSE_MAX_LENGTH = 200;

const uuid = z.uuid({ error: 'Invalid id' });

export const createWorksheetSchema = z
  .strictObject({
    classId: uuid,
    /** Some students of the class; omit for the whole class (current students only). */
    studentIds: z.array(uuid).min(1, 'Choose at least one student').max(200).optional(),
    mode: z.enum(['interactive', 'paper'], { error: 'Choose interactive or paper' }),
    source: z.enum(['skill', 'adaptive']),
    skillIds: z
      .array(uuid)
      .max(WORKSHEET_MAX_SKILLS, `Choose at most ${WORKSHEET_MAX_SKILLS} skills`)
      .optional(),
    count: z
      .number({ error: 'Choose how many problems' })
      .int()
      .min(1, 'At least 1 problem')
      .max(WORKSHEET_MAX_ITEMS, `At most ${WORKSHEET_MAX_ITEMS} problems`)
      .default(10),
    /** 'auto' picks each skill's difficulty from the student's mastery score. */
    difficulty: z
      .union([z.literal(1), z.literal(2), z.literal(3), z.literal('auto')])
      .default('auto'),
    dueAt: z.iso.datetime({ offset: true, error: 'Choose a valid due date' }).nullish(),
  })
  .refine((v) => v.source !== 'skill' || (v.skillIds?.length ?? 0) > 0, {
    message: 'Choose at least one skill',
    path: ['skillIds'],
  });
export type CreateWorksheetInput = z.input<typeof createWorksheetSchema>;

export const submitAnswerSchema = z.strictObject({
  response: z.string().max(RESPONSE_MAX_LENGTH, 'That answer is too long'),
  timeMs: z.number().int().min(0).max(3_600_000).nullish(),
});

export type WorksheetMode = 'interactive' | 'paper';
export type WorksheetSource = 'skill' | 'adaptive' | 'placement';
export type WorksheetStatus = 'assigned' | 'in_progress' | 'completed' | 'cancelled';

/** Prompt parts, as stored by the generators (text, KaTeX math, visual specs). */
export type PromptPartJson =
  | { type: 'text'; value: string }
  | { type: 'math'; latex: string }
  | { type: 'visual'; visual: { kind: string } & Record<string, unknown> };

/** What a student needs to answer an item, without the answer. */
export interface ItemInput {
  /** The answer type (integer, fraction, comparison, multipleChoice, …). */
  type: string;
  /** Multiple-choice options, in display order. */
  options?: string[];
}

export interface StudentItem {
  id: string;
  position: number;
  /** T10.3: for the lesson (Help) button. */
  skillId: string;
  prompt: PromptPartJson[];
  input: ItemInput;
  /** Present once answered. */
  result: { response: string | null; isCorrect: boolean } | null;
}

export interface WorksheetCounts {
  total: number;
  answered: number;
  correct: number;
}

export interface StudentWorksheetSummary extends WorksheetCounts {
  id: string;
  mode: WorksheetMode;
  source: WorksheetSource;
  status: WorksheetStatus;
  dueAt: string | null;
  createdAt: string;
  /** Skill names on the worksheet, in order of first appearance. */
  skills: string[];
}

export interface StudentWorksheetResponse {
  worksheet: StudentWorksheetSummary & { items: StudentItem[] };
}

export interface StudentWorksheetsResponse {
  worksheets: StudentWorksheetSummary[];
}

export type SubmitAnswerResponse =
  | { result: 'invalid'; message: string }
  | {
      result: 'recorded';
      isCorrect: boolean;
      message?: string;
      correctAnswer: string;
      explanation: PromptPartJson[] | null;
      showLesson: boolean;
      /** Items still unanswered on the worksheet. */
      remaining: number;
    };

export interface WorksheetSkillResult {
  skillId: string;
  name: string;
  correct: number;
  total: number;
}

export interface WorksheetCompletionSummary {
  worksheetId: string;
  correct: number;
  total: number;
  skills: WorksheetSkillResult[];
  /** Skills that became mastered during this worksheet. */
  newlyMastered: { skillId: string; name: string }[];
}

export interface PracticeResponse {
  kind: 'placement' | 'practice';
  /** False when an unfinished worksheet was resumed. */
  created: boolean;
  worksheet: StudentWorksheetResponse['worksheet'];
}

// Teacher views (T7.7, T7.11).

export interface AssignmentStudentRow extends WorksheetCounts {
  worksheetId: string;
  student: { id: string; firstName: string; lastInitial: string };
  status: WorksheetStatus;
  completedAt: string | null;
}

export interface Assignment {
  batchId: string;
  mode: WorksheetMode;
  source: WorksheetSource;
  createdAt: string;
  dueAt: string | null;
  skills: string[];
  itemCount: number;
  worksheets: AssignmentStudentRow[];
}

export interface ClassAssignmentsResponse {
  assignments: Assignment[];
}

export interface CreateWorksheetsResponse {
  /** Null for a parent's worksheet, which isn't part of a class assignment. */
  batchId: string | null;
  worksheets: { id: string; studentId: string; shortCode: string; itemCount: number }[];
}

export interface ReviewItem {
  id: string;
  position: number;
  skill: { id: string; name: string };
  difficulty: number;
  isReview: boolean;
  prompt: PromptPartJson[];
  correctAnswer: string;
  explanation: PromptPartJson[] | null;
  attempt: {
    response: string | null;
    isCorrect: boolean;
    timeMs: number | null;
    source: 'interactive' | 'paper';
    createdAt: string;
  } | null;
}

export interface ReviewWorksheet extends StudentWorksheetSummary {
  shortCode: string;
  completedAt: string | null;
  student: { id: string; firstName: string; lastInitial: string };
  /** Who made it; parents may enter paper results only for worksheets a parent made. */
  createdByRole: 'teacher' | 'parent' | 'student';
  items: ReviewItem[];
}

export interface WorksheetReviewResponse {
  worksheet: ReviewWorksheet;
}

// Paper worksheets (Phase 9).

/** T9.3: a parent's (or teacher's) paper practice for one child, outside any class assignment. */
export const createChildWorksheetSchema = z
  .strictObject({
    source: z.enum(['skill', 'adaptive']),
    skillIds: z
      .array(uuid)
      .max(WORKSHEET_MAX_SKILLS, `Choose at most ${WORKSHEET_MAX_SKILLS} skills`)
      .optional(),
    count: z
      .number({ error: 'Choose how many problems' })
      .int()
      .min(1, 'At least 1 problem')
      .max(WORKSHEET_MAX_ITEMS, `At most ${WORKSHEET_MAX_ITEMS} problems`)
      .default(10),
    difficulty: z
      .union([z.literal(1), z.literal(2), z.literal(3), z.literal('auto')])
      .default('auto'),
  })
  .refine((v) => v.source !== 'skill' || (v.skillIds?.length ?? 0) > 0, {
    message: 'Choose at least one skill',
    path: ['skillIds'],
  });
export type CreateChildWorksheetInput = z.input<typeof createChildWorksheetSchema>;

/** T9.4: ✓/✗ for some or all of a paper worksheet's unanswered problems. */
export const paperResultsSchema = z.strictObject({
  marks: z
    .array(z.strictObject({ itemId: uuid, isCorrect: z.boolean() }))
    .min(1, 'Mark at least one problem')
    .max(WORKSHEET_MAX_ITEMS),
});
export type PaperResultsInput = z.infer<typeof paperResultsSchema>;

/** Worksheet short codes are 8 characters from the unambiguous code alphabet. */
export const worksheetCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{8}$/, 'Worksheet codes are 8 letters and numbers');

export interface WorksheetBatchResponse {
  worksheets: ReviewWorksheet[];
}

export interface ChildWorksheetSummary extends StudentWorksheetSummary {
  shortCode: string;
  completedAt: string | null;
  createdByRole: 'teacher' | 'parent' | 'student';
}

export interface ChildWorksheetsResponse {
  worksheets: ChildWorksheetSummary[];
}

export interface WorksheetLookupResponse {
  worksheetId: string;
}
