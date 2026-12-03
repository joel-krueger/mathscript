import { formatAnswer, type AnswerSpec } from '@mathscript/generators';
import type {
  PromptPartJson,
  ReviewItem,
  ReviewWorksheet,
  StudentItem,
  StudentWorksheetSummary,
  WorksheetCompletionSummary,
} from '@mathscript/shared';

// Turning worksheet rows into API responses. Student views never include answers.

export const WORKSHEET_SELECT = {
  id: true,
  studentId: true,
  classId: true,
  mode: true,
  source: true,
  status: true,
  dueAt: true,
  createdAt: true,
  completedAt: true,
  shortCode: true,
  batchId: true,
  createdByRole: true,
  items: {
    orderBy: { position: 'asc' },
    select: {
      id: true,
      position: true,
      skillId: true,
      difficulty: true,
      isReview: true,
      problemJson: true,
      skill: { select: { name: true } },
      attempt: {
        select: {
          isCorrect: true,
          responseJson: true,
          timeMs: true,
          source: true,
          createdAt: true,
        },
      },
    },
  },
} as const;

interface StoredProblem {
  prompt: PromptPartJson[];
  answer: AnswerSpec;
  explanation?: PromptPartJson[];
}

type Attempt = {
  isCorrect: boolean;
  responseJson: unknown;
  timeMs: number | null;
  source: 'interactive' | 'paper';
  createdAt: Date;
};

export interface WorksheetRow {
  id: string;
  studentId: string;
  mode: 'interactive' | 'paper';
  source: 'skill' | 'adaptive' | 'placement';
  status: 'assigned' | 'in_progress' | 'completed' | 'cancelled';
  dueAt: Date | null;
  createdAt: Date;
  completedAt: Date | null;
  shortCode: string;
  items: {
    id: string;
    position: number;
    skillId: string;
    difficulty: number;
    isReview: boolean;
    problemJson: unknown;
    skill: { name: string };
    attempt: Attempt | null;
  }[];
}

const problemOf = (json: unknown) => json as StoredProblem;

/** The typed response, if the attempt was typed (paper marks have none). */
export const responseText = (a: Pick<Attempt, 'responseJson'>) => {
  const r = a.responseJson as { kind?: string; value?: unknown };
  return r.kind === 'typed' && typeof r.value === 'string' ? r.value : null;
};

export function toSummary(ws: WorksheetRow): StudentWorksheetSummary {
  const skills: string[] = [];
  for (const item of ws.items) if (!skills.includes(item.skill.name)) skills.push(item.skill.name);
  return {
    id: ws.id,
    mode: ws.mode,
    source: ws.source,
    status: ws.status,
    dueAt: ws.dueAt?.toISOString() ?? null,
    createdAt: ws.createdAt.toISOString(),
    skills,
    total: ws.items.length,
    answered: ws.items.filter((i) => i.attempt).length,
    correct: ws.items.filter((i) => i.attempt?.isCorrect).length,
  };
}

/** A worksheet with its student's name, for the adult views (review, printing). */
export const REVIEW_SELECT = {
  ...WORKSHEET_SELECT,
  student: { select: { id: true, firstName: true, lastInitial: true } },
} as const;
export type ReviewRow = WorksheetRow & {
  createdByRole: 'teacher' | 'parent' | 'student';
  student: { id: string; firstName: string; lastInitial: string };
};

/** T7.11/T9.1: everything about a worksheet, answers included. Adults only. */
export function toReviewWorksheet(ws: ReviewRow): ReviewWorksheet {
  return {
    ...toSummary(ws),
    shortCode: ws.shortCode,
    completedAt: ws.completedAt?.toISOString() ?? null,
    student: ws.student,
    createdByRole: ws.createdByRole,
    items: ws.items.map(toReviewItem),
  };
}

/** T7.4: an item for the student: prompt and input kind, never the answer or explanation. */
export function toStudentItem(item: WorksheetRow['items'][number]): StudentItem {
  const { prompt, answer } = problemOf(item.problemJson);
  return {
    id: item.id,
    position: item.position,
    skillId: item.skillId,
    prompt,
    input:
      answer.type === 'multipleChoice'
        ? { type: answer.type, options: answer.options }
        : { type: answer.type },
    result: item.attempt
      ? { response: responseText(item.attempt), isCorrect: item.attempt.isCorrect }
      : null,
  };
}

/** T7.11: everything about an item, for adults. */
export function toReviewItem(item: WorksheetRow['items'][number]): ReviewItem {
  const problem = problemOf(item.problemJson);
  return {
    id: item.id,
    position: item.position,
    skill: { id: item.skillId, name: item.skill.name },
    difficulty: item.difficulty,
    isReview: item.isReview,
    prompt: problem.prompt,
    correctAnswer: formatAnswer(problem.answer),
    explanation: problem.explanation ?? null,
    attempt: item.attempt
      ? {
          response: responseText(item.attempt),
          isCorrect: item.attempt.isCorrect,
          timeMs: item.attempt.timeMs,
          source: item.attempt.source,
          createdAt: item.attempt.createdAt.toISOString(),
        }
      : null,
  };
}

/** T7.6: score and per-skill results. */
export function completionSummary(
  ws: WorksheetRow,
  newlyMastered: { skillId: string; name: string }[],
): WorksheetCompletionSummary {
  const bySkill = new Map<
    string,
    { skillId: string; name: string; correct: number; total: number }
  >();
  for (const item of ws.items) {
    const row = bySkill.get(item.skillId) ?? {
      skillId: item.skillId,
      name: item.skill.name,
      correct: 0,
      total: 0,
    };
    row.total++;
    if (item.attempt?.isCorrect) row.correct++;
    bySkill.set(item.skillId, row);
  }
  return {
    worksheetId: ws.id,
    correct: ws.items.filter((i) => i.attempt?.isCorrect).length,
    total: ws.items.length,
    skills: [...bySkill.values()],
    newlyMastered,
  };
}
