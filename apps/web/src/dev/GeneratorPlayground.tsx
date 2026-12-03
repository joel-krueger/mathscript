import { useMemo, useState, type FormEvent } from 'react';
import { MAX_SEED, randomSeed } from '@mathscript/shared';
import {
  checkAnswer,
  formatAnswer,
  listGenerators,
  type CheckResult,
  type Difficulty,
  type Problem,
} from '@mathscript/generators';
import { Button, Card, SelectField } from '../components/ui';
import { PromptParts, ProblemView } from '../problems/ProblemView';

const GENERATORS = listGenerators();

/** T5.12: try generators in the browser. Development builds only (see App.tsx). */
export function GeneratorPlayground() {
  const [key, setKey] = useState(GENERATORS[0]?.key ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>(1);
  const [seed, setSeed] = useState(1);
  const generator = GENERATORS.find((g) => g.key === key);

  const result = useMemo((): { problem: Problem } | { error: string } | null => {
    if (!generator) return null;
    try {
      return { problem: generator.generate({ seed, difficulty }) };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [generator, seed, difficulty]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-800">Generator playground</h2>
        <p className="text-sm text-slate-600">
          Development only. Problems are rebuilt from the seed.
        </p>
      </div>

      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Generator"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            options={GENERATORS.map((g) => ({ value: g.key, label: `${g.key} (v${g.version})` }))}
          />
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-slate-700">Seed</span>
            <input
              type="number"
              min={0}
              max={MAX_SEED}
              value={seed}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 0 && n <= MAX_SEED) setSeed(n);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-lg"
            />
          </label>
        </div>
        {generator ? <p className="mt-2 text-sm text-slate-600">{generator.description}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-700">Difficulty</span>
          {([1, 2, 3] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={difficulty === d}
              onClick={() => setDifficulty(d)}
              className={`rounded-lg px-4 py-1.5 font-semibold ring-1 ${
                difficulty === d
                  ? 'bg-indigo-600 text-white ring-indigo-600'
                  : 'text-indigo-700 ring-indigo-200 hover:bg-indigo-50'
              }`}
            >
              {d}
            </button>
          ))}
          <span className="grow" />
          <Button variant="quiet" onClick={() => setSeed((s) => (s >= MAX_SEED ? 0 : s + 1))}>
            Next seed
          </Button>
          <Button variant="quiet" onClick={() => setSeed(randomSeed())}>
            Random seed
          </Button>
        </div>
      </Card>

      {result && 'error' in result ? (
        <Card>
          <p role="alert" className="text-red-700">
            The generator threw: {result.error}
          </p>
        </Card>
      ) : null}
      {result && 'problem' in result ? (
        <ProblemPanel key={`${key}:${difficulty}:${seed}`} problem={result.problem} />
      ) : null}
    </div>
  );
}

function ProblemPanel({ problem }: { problem: Problem }) {
  const [response, setResponse] = useState('');
  const [verdict, setVerdict] = useState<CheckResult>();

  function onCheck(event: FormEvent) {
    event.preventDefault();
    setVerdict(checkAnswer(problem.answer, response));
  }

  return (
    <>
      <Card>
        <ProblemView problem={problem} />
        {problem.answer.type === 'multipleChoice' ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {problem.answer.options.map((o) => (
              <li key={o} className="rounded-lg px-3 py-1 ring-1 ring-slate-300">
                {o}
              </li>
            ))}
          </ul>
        ) : null}
        <form onSubmit={onCheck} className="mt-6 flex flex-wrap items-end gap-3">
          <label className="block grow">
            <span className="mb-1 block text-sm font-semibold text-slate-700">Try an answer</span>
            <input
              value={response}
              onChange={(e) => {
                setResponse(e.target.value);
                setVerdict(undefined);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-lg"
            />
          </label>
          <Button type="submit">Check</Button>
        </form>
        {verdict ? (
          <p
            role="status"
            className={`mt-3 font-semibold ${
              verdict.result === 'correct'
                ? 'text-green-700'
                : verdict.result === 'incorrect'
                  ? 'text-red-700'
                  : 'text-amber-700'
            }`}
          >
            {verdict.result === 'correct'
              ? 'Correct'
              : verdict.result === 'incorrect'
                ? 'Not quite'
                : 'Can’t read that'}
            {'message' in verdict && verdict.message ? `: ${verdict.message}` : ''}
          </p>
        ) : null}
      </Card>

      <Card>
        <h3 className="font-bold text-slate-800">Answer</h3>
        <p className="mt-1 font-mono text-lg" data-testid="answer">
          {formatAnswer(problem.answer)}
        </p>
        {problem.explanation ? (
          <>
            <h3 className="mt-4 font-bold text-slate-800">Explanation</h3>
            <div className="mt-1">
              <PromptParts parts={problem.explanation} size="md" />
            </div>
          </>
        ) : null}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-600">
            Problem JSON
          </summary>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-100 p-3 text-xs">
            {JSON.stringify(problem, null, 2)}
          </pre>
        </details>
      </Card>
    </>
  );
}
