import { z } from 'zod';

// Answer specs (T5.3, T5.3b): what a correct answer is, stored with each problem. checkAnswer()
// compares a student's typed or chosen response with one of these.

const int = z.number().int();
const finite = z.number().finite();
const variable = z.string().regex(/^[a-z]$/, 'variables are single lowercase letters');

export const answerSpecSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('integer'), value: int }),
  z.strictObject({ type: z.literal('decimal'), value: finite }),
  z.strictObject({
    type: z.literal('fraction'),
    numerator: int,
    denominator: int.refine((d) => d !== 0, 'denominator can’t be 0'),
    /** Only the fully simplified form counts (e.g. 2/4 is wrong for 1/2). */
    requireSimplest: z.boolean().optional(),
  }),
  z
    .strictObject({
      type: z.literal('multipleChoice'),
      /** Shown in this order; the response is the chosen option's text. */
      options: z.array(z.string().min(1)).min(2).max(6),
      correctIndex: int.nonnegative(),
    })
    .refine((s) => s.correctIndex < s.options.length, 'correctIndex is out of range')
    .refine((s) => new Set(s.options).size === s.options.length, 'options must be unique'),
  z.strictObject({ type: z.literal('comparison'), value: z.enum(['<', '>', '=']) }),
  z.strictObject({ type: z.literal('orderedList'), values: z.array(finite).min(1).max(20) }),
  // Grades 6–8 (T5.3b)
  z.strictObject({
    type: z.literal('mixedNumber'),
    /** The value as an improper fraction; formatted as a mixed number. */
    numerator: int,
    denominator: int.positive(),
    /** Only a mixed number with a fraction part in lowest terms counts. */
    requireSimplest: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('ratio'),
    a: finite.nonnegative(),
    b: finite.positive(),
    requireSimplest: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('percent'), value: finite }),
  z.strictObject({ type: z.literal('coordinate'), x: finite, y: finite }),
  z.strictObject({
    type: z.literal('expression'),
    /** The answer in the same syntax students type, e.g. "2x + 6". Checked by equivalence. */
    expr: z.string().min(1),
    variables: z.array(variable).max(3),
  }),
  z.strictObject({ type: z.literal('equationSolution'), variable, value: finite }),
  z.strictObject({
    type: z.literal('inequality'),
    variable,
    op: z.enum(['<', '>', '<=', '>=']),
    value: finite,
  }),
]);
export type AnswerSpec = z.infer<typeof answerSpecSchema>;
export type AnswerType = AnswerSpec['type'];
