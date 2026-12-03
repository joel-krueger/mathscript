# Writing a problem generator

A generator makes practice problems for one skill. It lives in `packages/generators` and is named
by the `generator:` key of a skill in the catalog (see [curriculum.md](curriculum.md)).

Start by copying the reference generator,
[`add-within-10.ts`](../packages/generators/src/generators/add-within-10.ts). Its comments explain
each step.

## The contract

```ts
defineGenerator({
  key: 'add-within-10', // matches the catalog; never rename once used
  version: 1, // bump when a stored seed would make a different problem
  description: 'Addition with sums to 10.',
  generate({ seed, difficulty }) {
    const rng = createRng(seed);
    // …
    return { prompt, answer, explanation };
  },
});
```

- **Pure and seeded.** Use `createRng(seed)` (from `@mathscript/shared`) for every random choice.
  No `Math.random`, no dates, no network. Worksheets store only the seed and rebuild the problem
  from it, on the server and in the browser.
- **Stable.** Draw random numbers in a fixed order. If you change what a seed produces, bump
  `version`; stored items keep the version they were made with.
- **Difficulty 1, 2, 3.** Each generator supports all three. Write down what each level means in a
  comment at the top of the file.
- **Data only.** A problem is JSON: prompt parts, an answer spec and an explanation.

## Prompt parts

| Part                       | Use                                                       |
| -------------------------- | --------------------------------------------------------- |
| `text('How many?')`        | Short plain text.                                         |
| `math('3 + \\square = 8')` | KaTeX. Use `\\square` for a blank and `\\, ?` for "= ?".  |
| `visual({...})`            | A picture described as data. The web app draws it as SVG. |

Visual kinds today: `objects` (countable icons in a line, rows of 5, or scattered with a
`layoutSeed`), `numberLine`, `tenFrame` and `baseTen`. The schemas are in
[`prompt.ts`](../packages/generators/src/prompt.ts). A new kind needs a schema there and an SVG
component in `apps/web/src/problems/visuals`; until then the web app shows a placeholder.

## Answer specs

`checkAnswer(spec, response)` returns `correct`, `incorrect` (optionally with a hint such as "write
it in simplest form"), or `invalid` (the response couldn't be read; it doesn't count as wrong).
`formatAnswer(spec)` gives the answer as a student would type it.

| Type               | Example spec                                        | Accepts                        |
| ------------------ | --------------------------------------------------- | ------------------------------ |
| `integer`          | `{ value: 7 }`                                      | `7`, `07`, `1,200`, `−3`       |
| `decimal`          | `{ value: 0.5 }`                                    | `0.5`, `.5`, `0.50`            |
| `fraction`         | `{ numerator: 1, denominator: 2, requireSimplest }` | `1/2`, `2/4` (unless simplest) |
| `multipleChoice`   | `{ options: ['3','5','7'], correctIndex: 1 }`       | the chosen option's text       |
| `comparison`       | `{ value: '<' }`                                    | `<`, `less than`               |
| `orderedList`      | `{ values: [2, 5, 8] }`                             | `2, 5, 8`, `2 5 8`             |
| `mixedNumber`      | `{ numerator: 7, denominator: 2 }`                  | `3 1/2`, `7/2`, `3.5`          |
| `ratio`            | `{ a: 2, b: 3 }`                                    | `2:3`, `2 to 3`, `4:6`         |
| `percent`          | `{ value: 25 }`                                     | `25%`, `25`                    |
| `coordinate`       | `{ x: 3, y: -2 }`                                   | `(3, -2)`                      |
| `expression`       | `{ expr: '2x + 6', variables: ['x'] }`              | any equivalent: `2(x + 3)`     |
| `equationSolution` | `{ variable: 'x', value: 4 }`                       | `x = 4`, `4`                   |
| `inequality`       | `{ variable: 'x', op: '>', value: 3 }`              | `x > 3`, `3 < x`               |

Expressions are compared by evaluating both at fixed sample points, so any equivalent form counts.

## Helpers

- **Words** ([`words.ts`](../packages/generators/src/words.ts)): `NAMES` (varied, no pronouns
  needed), `NOUNS` with correct plurals (`mouse`/`mice`), and `fill('{name} has {n}.', { name,
n: [3, noun] })`, which throws on a missing variable.
- **Distractors** ([`distractors.ts`](../packages/generators/src/distractors.ts)):
  `makeDistractors(correct, [offByOne, operationSwap(a, b), forgotToRegroup(a, b)], rng)` returns
  unique wrong answers that model real mistakes, then `multipleChoice(correct, distractors, rng)`.

## Registering and testing

1. Add the generator to `ALL_GENERATORS` in `src/generators/index.ts`.
2. Set `generator: <key>` on the skill in the catalog and remove `status: pending`.
3. The shared test in `generators.test.ts` runs the **test kit** on every registered generator:
   500 seeds per difficulty, checking that each problem is deterministic, matches the schema,
   survives JSON, and that `formatAnswer` passes `checkAnswer`; and that 10-problem sets repeat at
   most 10% of the time (`generateSet` rerolls repeats).
4. Add your own constraints, for example that sums stay in range:

   ```ts
   expect(
     checkGenerator(myGenerator, {
       constraints: (problem, difficulty) => (tooBig(problem) ? 'sum over 10' : undefined),
     }),
   ).toEqual([]);
   ```

5. Try it in the browser: `pnpm dev:web`, then open <http://localhost:5173/dev/generators>
   (development builds only). Pick the generator, step through seeds and difficulties, and type
   answers to see how they're checked.
