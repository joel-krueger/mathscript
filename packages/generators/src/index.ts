export const packageName = '@mathscript/generators';

export * from './prompt.js';
export * from './answers/spec.js';
export { checkAnswer, formatAnswer, type CheckResult } from './answers/check.js';
export { ExpressionError, equivalent, parseExpression } from './answers/expression.js';
export * from './types.js';
export * from './registry.js';
export * from './set.js';
export * from './kit.js';
export * from './distractors.js';
export * from './words.js';
