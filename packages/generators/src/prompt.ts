import { z } from 'zod';

// Prompt parts and visual specs (T5.4). Problems are stored as JSON (worksheet_items.problem_json),
// so visuals are *data* that the web app renders, never markup. Add a visual kind here, then its
// SVG component in apps/web/src/problems/visuals; the renderer shows a placeholder for any kind
// it doesn't know yet.

/** Icons for countable objects. The web app maps each to an SVG. */
export const OBJECT_ICONS = ['apple', 'star', 'ball', 'fish', 'flower', 'car', 'dot'] as const;
export type ObjectIcon = (typeof OBJECT_ICONS)[number];

const count = (max: number) => z.number().int().min(0).max(max);

/** T5.11a: groups of countable objects. Several groups render side by side (e.g. 3 + 2). */
export const objectsVisualSchema = z.strictObject({
  kind: z.literal('objects'),
  groups: z
    .array(z.strictObject({ icon: z.enum(OBJECT_ICONS), count: count(30) }))
    .min(1)
    .max(4),
  /**
   * `line`: one row; `array`: rows of 5; `scattered`: random positions, fixed by `layoutSeed` so
   * the same problem always looks the same.
   */
  arrangement: z.enum(['line', 'array', 'scattered']),
  layoutSeed: z.number().int().min(0).optional(),
  /** Objects drawn crossed out at the end of the last group (for "take away"). */
  crossedOut: count(30).optional(),
});

/** T5.11b: a number line with optional highlighted points and jumps. */
export const numberLineVisualSchema = z
  .strictObject({
    kind: z.literal('numberLine'),
    min: z.number(),
    max: z.number(),
    /** Distance between ticks. */
    step: z.number().positive(),
    /** Which ticks get numbers (default all). */
    labels: z.enum(['all', 'ends', 'none']).optional(),
    points: z.array(z.number()).max(10).optional(),
    jumps: z
      .array(z.strictObject({ from: z.number(), to: z.number() }))
      .max(10)
      .optional(),
  })
  .refine((v) => v.max > v.min, 'max must be greater than min')
  .refine((v) => (v.max - v.min) / v.step <= 40, 'at most 40 ticks');

/** T5.11c: one ten-frame (up to 10) or two (up to 20). */
export const tenFrameVisualSchema = z.strictObject({
  kind: z.literal('tenFrame'),
  filled: count(20),
  /** Default 1. */
  frames: z.union([z.literal(1), z.literal(2)]).optional(),
});

/** T5.11c: base-ten blocks. */
export const baseTenVisualSchema = z.strictObject({
  kind: z.literal('baseTen'),
  hundreds: count(9),
  tens: count(9),
  ones: count(19),
});

export const visualSchema = z.discriminatedUnion('kind', [
  objectsVisualSchema,
  numberLineVisualSchema,
  tenFrameVisualSchema,
  baseTenVisualSchema,
]);
export type Visual = z.infer<typeof visualSchema>;
export type VisualKind = Visual['kind'];

export const promptPartSchema = z.discriminatedUnion('type', [
  /** Plain text. Keep it short; young students may hear it read aloud later. */
  z.strictObject({ type: z.literal('text'), value: z.string().min(1).max(500) }),
  /** A math expression in KaTeX syntax, e.g. "3 + 4 = ?". */
  z.strictObject({ type: z.literal('math'), latex: z.string().min(1).max(500) }),
  z.strictObject({ type: z.literal('visual'), visual: visualSchema }),
]);
export type PromptPart = z.infer<typeof promptPartSchema>;

// Small constructors so generator code reads naturally.
export const text = (value: string): PromptPart => ({ type: 'text', value });
export const math = (latex: string): PromptPart => ({ type: 'math', latex });
export const visual = (v: Visual): PromptPart => ({ type: 'visual', visual: v });
