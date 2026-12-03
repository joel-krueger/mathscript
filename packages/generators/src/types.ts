import { z } from 'zod';
import { answerSpecSchema, type AnswerSpec } from './answers/spec.js';
import { promptPartSchema, type PromptPart } from './prompt.js';

// The generator interface (T5.2). A generator is a pure function from (seed, difficulty) to a
// problem: no database, no clock, no Math.random. The same inputs must always give the same
// problem, because only the seed is stored and the problem is rebuilt from it.

export type Difficulty = 1 | 2 | 3;
export const DIFFICULTIES: readonly Difficulty[] = [1, 2, 3];

export interface Problem {
  prompt: PromptPart[];
  answer: AnswerSpec;
  /** Shown after a wrong answer: how to get the right one. */
  explanation?: PromptPart[];
}

export const problemSchema = z.strictObject({
  prompt: z.array(promptPartSchema).min(1).max(10),
  answer: answerSpecSchema,
  explanation: z.array(promptPartSchema).max(10).optional(),
});

export interface Generator {
  /** Matches the `generator:` key in the skill catalog. Never rename once used. */
  key: string;
  /**
   * Bump when a change would turn a stored seed into a different problem. Stored items keep
   * their version so old worksheets can still be checked.
   */
  version: number;
  /** One line for the playground and docs. */
  description: string;
  generate(opts: { seed: number; difficulty: Difficulty }): Problem;
}

/** Identity helper that gives generator objects their type. */
export const defineGenerator = (gen: Generator): Generator => gen;
