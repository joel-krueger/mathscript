import type { PromptPartJson } from './worksheets/api.js';

// T10.2: a lesson as the API serves it. The Markdown is parsed on the server; worked examples are
// generated there too, so the web app only renders blocks.

export type LessonInlineJson =
  { type: 'text'; value: string; bold?: boolean } | { type: 'math'; latex: string };

export type LessonBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; inline: LessonInlineJson[] }
  | { type: 'list'; items: LessonInlineJson[][] }
  | { type: 'visual'; visual: { kind: string } & Record<string, unknown> }
  | {
      type: 'example';
      difficulty: 1 | 2 | 3;
      prompt: PromptPartJson[];
      /** The answer, formatted for display. */
      answer: string;
      /** How to get there, one part per step (empty if the generator gives none). */
      steps: PromptPartJson[];
    };

/** GET /api/skills/:id/lesson */
export interface LessonResponse {
  lesson: {
    id: string;
    skill: { id: string; name: string };
    title: string;
    version: number;
    blocks: LessonBlock[];
  };
}
