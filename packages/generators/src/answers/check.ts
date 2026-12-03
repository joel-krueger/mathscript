import type { AnswerSpec } from './spec.js';
import { ExpressionError, equivalent, parseExpression, variablesOf } from './expression.js';
import {
  type Frac,
  decimalToFrac,
  fracEquals,
  gcd,
  normalizeInput,
  parseFraction,
  parseInteger,
  parseNumber,
  parseRational,
  reduce,
  stripThousands,
} from './parse.js';

// checkAnswer (T5.3, T5.3b): compares a student's response with an answer spec.
//
// - `correct` / `incorrect`: the response was understood. `incorrect` may carry a message, e.g.
//   when a fraction has the right value but isn't simplified.
// - `invalid`: the response couldn't be read (letters in a number answer, unbalanced brackets).
//   The UI shows the message and lets the student fix it; it doesn't count as a wrong answer.
//
// Multiple-choice responses are the chosen option's text.

export type CheckResult =
  | { result: 'correct' }
  | { result: 'incorrect'; message?: string }
  | { result: 'invalid'; message: string };

const correct: CheckResult = { result: 'correct' };
const incorrect = (message?: string): CheckResult =>
  message ? { result: 'incorrect', message } : { result: 'incorrect' };
const invalid = (message: string): CheckResult => ({ result: 'invalid', message });
const verdict = (ok: boolean, message?: string) => (ok ? correct : incorrect(message));

const close = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

const NOT_SIMPLEST = 'That’s equal to the answer, but write it in simplest form.';

const isReduced = (f: Frac) => gcd(f.n, f.d) === 1;

const COMPARISON_WORDS: Record<string, '<' | '>' | '='> = {
  '<': '<',
  '>': '>',
  '=': '=',
  '==': '=',
  less: '<',
  'less than': '<',
  'is less than': '<',
  fewer: '<',
  greater: '>',
  'greater than': '>',
  'is greater than': '>',
  more: '>',
  equal: '=',
  equals: '=',
  'equal to': '=',
  'is equal to': '=',
  same: '=',
};

export function checkAnswer(spec: AnswerSpec, raw: string): CheckResult {
  const input = normalizeInput(raw);
  if (!input) return invalid('Type an answer first.');

  switch (spec.type) {
    case 'integer': {
      const v = parseInteger(input);
      if (v !== null) return verdict(v === spec.value);
      return parseNumber(input) !== null ? incorrect() : invalid('Type a whole number.');
    }

    case 'decimal': {
      const v = parseNumber(input);
      if (v === null) return invalid('Type a number, like 2.5.');
      return verdict(close(v, spec.value));
    }

    case 'fraction': {
      const f = parseFractionOrDecimal(input);
      if (!f) return invalid('Type a fraction, like 3/4.');
      const answer = { n: spec.numerator, d: spec.denominator };
      if (!fracEquals(f.value, answer)) return incorrect();
      if (spec.requireSimplest) {
        const simplest =
          f.form === 'whole' ||
          (f.form === 'fraction' && isReduced(f.value) && reduce(answer).d !== 1) ||
          (f.form === 'mixed' && f.part !== undefined && isReduced(f.part) && f.part.n < f.part.d);
        if (!simplest) return incorrect(NOT_SIMPLEST);
      }
      return correct;
    }

    case 'multipleChoice': {
      const key = (s: string) => normalizeInput(s).toLowerCase();
      const index = spec.options.findIndex((o) => key(o) === input.toLowerCase());
      if (index < 0) return invalid('Choose one of the answers.');
      return verdict(index === spec.correctIndex);
    }

    case 'comparison': {
      const v = COMPARISON_WORDS[input.toLowerCase()];
      if (!v) return invalid('Choose <, >, or =.');
      return verdict(v === spec.value);
    }

    case 'orderedList': {
      const tokens = stripThousands(input)
        .split(/[,;\s]+/)
        .filter(Boolean);
      const values = tokens.map(parseNumber);
      if (tokens.length === 0 || values.some((v) => v === null)) {
        return invalid('Type numbers separated by commas, like 3, 5, 8.');
      }
      return verdict(
        values.length === spec.values.length &&
          values.every((v, i) => close(v as number, spec.values[i] as number)),
      );
    }

    case 'mixedNumber': {
      const f = parseFractionOrDecimal(input);
      if (!f) return invalid('Type a mixed number, like 2 1/3.');
      const answer = { n: spec.numerator, d: spec.denominator };
      if (!fracEquals(f.value, answer)) return incorrect();
      if (spec.requireSimplest) {
        const a = reduce(answer);
        const ok =
          a.d === 1
            ? f.form === 'whole'
            : Math.abs(a.n) < a.d
              ? f.form === 'fraction' && isReduced(f.value)
              : f.form === 'mixed' &&
                f.part !== undefined &&
                isReduced(f.part) &&
                f.part.n < f.part.d;
        if (!ok)
          return incorrect(
            'That’s equal to the answer, but write it as a mixed number in simplest form.',
          );
      }
      return correct;
    }

    case 'ratio': {
      const m = /^(.+?)\s*(?::|\bto\b)\s*(.+)$/i.exec(input);
      const a = m ? parseNumber(m[1] as string) : null;
      const b = m ? parseNumber(m[2] as string) : null;
      if (a === null || b === null || b === 0 || a < 0 || b < 0) {
        return invalid('Type a ratio, like 3:4.');
      }
      if (!close(a * spec.b, b * spec.a)) return incorrect();
      if (
        spec.requireSimplest &&
        !(Number.isInteger(a) && Number.isInteger(b) && gcd(a, b) === 1)
      ) {
        return incorrect(NOT_SIMPLEST);
      }
      return correct;
    }

    case 'percent': {
      const v = parseNumber(input.replace(/\s?%$/, ''));
      if (v === null) return invalid('Type a percent, like 45%.');
      return verdict(close(v, spec.value));
    }

    case 'coordinate': {
      const m = /^\(?\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)?$/.exec(input);
      const x = m ? parseRational(m[1] as string) : null;
      const y = m ? parseRational(m[2] as string) : null;
      if (!x || !y) return invalid('Type a point, like (2, -3).');
      return verdict(close(x.n / x.d, spec.x) && close(y.n / y.d, spec.y));
    }

    case 'expression': {
      try {
        const response = parseExpression(input);
        const extra = [...variablesOf(response)].filter((v) => !spec.variables.includes(v));
        if (extra.length) {
          return invalid(
            spec.variables.length
              ? `Use only ${spec.variables.join(' and ')} in your answer.`
              : 'Your answer shouldn’t have any letters.',
          );
        }
        return verdict(equivalent(response, parseExpression(spec.expr), spec.variables));
      } catch (err) {
        if (err instanceof ExpressionError) return invalid(err.message);
        throw err;
      }
    }

    case 'equationSolution': {
      const left = /^([a-z])\s?=\s?(.+)$/i.exec(input);
      const right = left ? null : /^(.+?)\s?=\s?([a-z])$/i.exec(input);
      const name = (left?.[1] ?? right?.[2] ?? spec.variable).toLowerCase();
      const valueText = left?.[2] ?? right?.[1] ?? input;
      if (name !== spec.variable) return invalid(`Solve for ${spec.variable}.`);
      const v = parseRational(valueText);
      if (!v) return invalid(`Type the value of ${spec.variable}, like ${spec.variable} = 4.`);
      return verdict(close(v.n / v.d, spec.value));
    }

    case 'inequality': {
      const m = /^(.+?)\s?(<=|>=|=<|=>|<|>)\s?(.+)$/.exec(input);
      if (!m) return invalid(`Write an inequality, like ${spec.variable} > 4.`);
      let op = (m[2] as string).replace('=<', '<=').replace('=>', '>=') as '<' | '>' | '<=' | '>=';
      let left = (m[1] as string).toLowerCase();
      let right = m[3] as string;
      if (/^[a-z]$/.test(right.toLowerCase()) && !/^[a-z]$/.test(left)) {
        [left, right] = [right.toLowerCase(), left];
        op = ({ '<': '>', '>': '<', '<=': '>=', '>=': '<=' } as const)[op];
      }
      if (left !== spec.variable) return invalid(`Write an inequality for ${spec.variable}.`);
      const v = parseRational(right);
      if (!v) return invalid(`Write an inequality, like ${spec.variable} > 4.`);
      return verdict(op === spec.op && close(v.n / v.d, spec.value));
    }
  }
}

/**
 * A fraction, mixed number, or decimal. A decimal ("0.5") counts as equal but never as simplest
 * form, since the question asked for a fraction.
 */
function parseFractionOrDecimal(input: string): ReturnType<typeof parseFraction> {
  const f = parseFraction(input, { allowMixed: true });
  if (f) return f;
  if (!/^[+-]?(\d+\.\d*|\.\d+)$/.test(stripThousands(input))) return null;
  const value = decimalToFrac(input);
  return value ? { value, form: 'decimal' } : null;
}

/** The answer as a student would type it (and as shown after a wrong answer). */
export function formatAnswer(spec: AnswerSpec): string {
  switch (spec.type) {
    case 'integer':
    case 'decimal':
      return String(spec.value);
    case 'fraction': {
      const f = spec.requireSimplest
        ? reduce({ n: spec.numerator, d: spec.denominator })
        : { n: spec.numerator, d: spec.denominator };
      return f.d === 1 ? String(f.n) : `${f.n}/${f.d}`;
    }
    case 'multipleChoice':
      return spec.options[spec.correctIndex] ?? '';
    case 'comparison':
      return spec.value;
    case 'orderedList':
      return spec.values.join(', ');
    case 'mixedNumber': {
      const { n, d } = reduce({ n: spec.numerator, d: spec.denominator });
      const sign = n < 0 ? '-' : '';
      const whole = Math.floor(Math.abs(n) / d);
      const rest = Math.abs(n) % d;
      if (rest === 0) return `${sign}${whole}`;
      return whole === 0 ? `${sign}${rest}/${d}` : `${sign}${whole} ${rest}/${d}`;
    }
    case 'ratio':
      return `${spec.a}:${spec.b}`;
    case 'percent':
      return `${spec.value}%`;
    case 'coordinate':
      return `(${spec.x}, ${spec.y})`;
    case 'expression':
      return spec.expr;
    case 'equationSolution':
      return `${spec.variable} = ${spec.value}`;
    case 'inequality':
      return `${spec.variable} ${spec.op} ${spec.value}`;
  }
}
