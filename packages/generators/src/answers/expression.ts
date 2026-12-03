import { createRng } from '@mathscript/shared';

// A small algebra parser for T5.3b: expressions like "2(x+3)", "3x^2 - x/2", "(x+1)(x-1)".
// Answers are compared by *value*: both sides are evaluated at several random points, so any
// equivalent way of writing the answer is accepted ("2(x+3)" matches "2x+6").
//
// Grammar (implicit multiplication binds like *, and -x^2 means -(x^2)):
//   expr   := term (("+" | "-") term)*
//   term   := unary (("*" | "/" | implicit) unary)*
//   unary  := ("+" | "-") unary | power
//   power  := atom ("^" unary)?
//   atom   := number | variable | "(" expr ")"

export type Expr =
  | { op: 'num'; value: number }
  | { op: 'var'; name: string }
  | { op: 'neg'; arg: Expr }
  | { op: '+' | '-' | '*' | '/' | '^'; left: Expr; right: Expr };

export class ExpressionError extends Error {}

type Token =
  { kind: 'num'; value: number } | { kind: 'var'; name: string } | { kind: 'sym'; sym: string };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i] as string;
    if (c === ' ') {
      i++;
    } else if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(input.slice(i));
      if (!m) throw new ExpressionError(`“${c}” isn’t a number`);
      tokens.push({ kind: 'num', value: Number(m[1]) });
      i += m[1]!.length;
    } else if (/[a-zA-Z]/.test(c)) {
      // Each letter is its own variable, so "xy" means x·y.
      tokens.push({ kind: 'var', name: c.toLowerCase() });
      i++;
    } else if ('+-*/^()'.includes(c)) {
      tokens.push({ kind: 'sym', sym: c });
      i++;
    } else {
      throw new ExpressionError(`“${c}” can’t be used in an answer`);
    }
  }
  return tokens;
}

export function parseExpression(input: string): Expr {
  const tokens = tokenize(input);
  if (tokens.length === 0) throw new ExpressionError('Type an answer');
  let pos = 0;
  const peek = () => tokens[pos];
  const isSym = (t: Token | undefined, sym: string) => t?.kind === 'sym' && t.sym === sym;

  function expr(): Expr {
    let left = term();
    for (;;) {
      const t = peek();
      if (isSym(t, '+') || isSym(t, '-')) {
        pos++;
        left = { op: (t as { sym: '+' | '-' }).sym, left, right: term() };
      } else return left;
    }
  }
  function term(): Expr {
    let left = unary();
    for (;;) {
      const t = peek();
      if (isSym(t, '*') || isSym(t, '/')) {
        pos++;
        left = { op: (t as { sym: '*' | '/' }).sym, left, right: unary() };
      } else if (t && (t.kind !== 'sym' || t.sym === '(')) {
        // Implicit multiplication: 2x, 2(x+1), (x+1)(x-1), x y
        left = { op: '*', left, right: power() };
      } else return left;
    }
  }
  function unary(): Expr {
    const t = peek();
    if (isSym(t, '-')) {
      pos++;
      return { op: 'neg', arg: unary() };
    }
    if (isSym(t, '+')) {
      pos++;
      return unary();
    }
    return power();
  }
  function power(): Expr {
    const base = atom();
    if (isSym(peek(), '^')) {
      pos++;
      return { op: '^', left: base, right: unary() };
    }
    return base;
  }
  function atom(): Expr {
    const t = peek();
    if (!t) throw new ExpressionError('The answer ends too soon');
    pos++;
    if (t.kind === 'num') return { op: 'num', value: t.value };
    if (t.kind === 'var') return { op: 'var', name: t.name };
    if (t.sym === '(') {
      const inner = expr();
      if (!isSym(peek(), ')')) throw new ExpressionError('A “(” is missing its “)”');
      pos++;
      return inner;
    }
    throw new ExpressionError(`“${t.sym}” is in the wrong place`);
  }

  const result = expr();
  if (pos < tokens.length) {
    const t = tokens[pos] as Token;
    throw new ExpressionError(
      t.kind === 'sym' && t.sym === ')' ? 'There’s an extra “)”' : 'Check the answer’s format',
    );
  }
  return result;
}

export function variablesOf(e: Expr, into = new Set<string>()): Set<string> {
  if (e.op === 'var') into.add(e.name);
  else if (e.op === 'neg') variablesOf(e.arg, into);
  else if (e.op !== 'num') {
    variablesOf(e.left, into);
    variablesOf(e.right, into);
  }
  return into;
}

export function evaluate(e: Expr, vars: Record<string, number>): number {
  switch (e.op) {
    case 'num':
      return e.value;
    case 'var': {
      const v = vars[e.name];
      if (v === undefined) throw new ExpressionError(`Unknown variable “${e.name}”`);
      return v;
    }
    case 'neg':
      return -evaluate(e.arg, vars);
    case '+':
      return evaluate(e.left, vars) + evaluate(e.right, vars);
    case '-':
      return evaluate(e.left, vars) - evaluate(e.right, vars);
    case '*':
      return evaluate(e.left, vars) * evaluate(e.right, vars);
    case '/':
      return evaluate(e.left, vars) / evaluate(e.right, vars);
    case '^':
      return evaluate(e.left, vars) ** evaluate(e.right, vars);
  }
}

const close = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * True when two expressions agree at 8 sample points (fixed seed, so the result is
 * deterministic). Points where either side is undefined (division by zero) are skipped.
 */
export function equivalent(a: Expr, b: Expr, variables: string[]): boolean {
  const rng = createRng(20261203);
  let compared = 0;
  for (let i = 0; i < 40 && compared < 8; i++) {
    const vars = Object.fromEntries(variables.map((v) => [v, rng.int(-50, 50) / 7]));
    const x = evaluate(a, vars);
    const y = evaluate(b, vars);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (!close(x, y)) return false;
    compared++;
  }
  return compared > 0;
}
