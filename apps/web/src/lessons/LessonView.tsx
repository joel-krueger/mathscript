import { useId, useState } from 'react';
import type { PromptPart, Visual } from '@mathscript/generators';
import type { LessonBlock, LessonInlineJson, LessonResponse } from '@mathscript/shared';
import { MathText } from '../problems/MathText';
import { PromptParts, VisualView } from '../problems/ProblemView';

type Lesson = LessonResponse['lesson'];
type ExampleBlock = Extract<LessonBlock, { type: 'example' }>;

/**
 * T10.2: a lesson, block by block. Worked examples reveal their steps one at a time, so a
 * student can follow along instead of reading the whole solution at once.
 */
export function LessonView({ lesson, titleId }: { lesson: Lesson; titleId?: string }) {
  let example = 0;
  return (
    <article aria-labelledby={titleId} className="space-y-4 text-xl text-slate-800">
      <h2 id={titleId} className="text-3xl font-bold text-indigo-700">
        {lesson.title}
      </h2>
      {lesson.blocks.map((block, i) => {
        switch (block.type) {
          case 'heading':
            return (
              <h3 key={i} className="pt-2 text-2xl font-bold text-slate-800">
                {block.text}
              </h3>
            );
          case 'paragraph':
            return (
              <p key={i}>
                <Inline parts={block.inline} />
              </p>
            );
          case 'list':
            return (
              <ul key={i} className="list-disc space-y-1 pl-8">
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Inline parts={item} />
                  </li>
                ))}
              </ul>
            );
          case 'visual':
            return (
              <div key={i} className="flex justify-center py-1">
                <VisualView visual={block.visual as Visual} />
              </div>
            );
          case 'example':
            return <WorkedExample key={i} example={block} number={++example} />;
          default:
            return null;
        }
      })}
    </article>
  );
}

function Inline({ parts }: { parts: LessonInlineJson[] }) {
  return parts.map((part, i) =>
    part.type === 'math' ? (
      <MathText key={i} latex={part.latex} />
    ) : part.bold ? (
      <strong key={i}>{part.value}</strong>
    ) : (
      <span key={i}>{part.value}</span>
    ),
  );
}

function WorkedExample({ example, number }: { example: ExampleBlock; number: number }) {
  // How many steps are showing; one more than the steps means the answer is showing too.
  const [shown, setShown] = useState(0);
  const labelId = useId();
  const total = example.steps.length;
  const done = shown > total;
  const button =
    shown === 0
      ? total
        ? 'Show me how'
        : 'Show the answer'
      : shown < total
        ? 'Next step'
        : 'Show the answer';

  return (
    <section aria-labelledby={labelId} className="rounded-2xl bg-sky-50 p-5 ring-1 ring-sky-200">
      <h3 id={labelId} className="text-lg font-bold tracking-wide text-sky-800 uppercase">
        Example {number}
      </h3>
      <div className="mt-2">
        <PromptParts parts={example.prompt as PromptPart[]} size="md" />
      </div>
      <ol aria-live="polite" className="mt-3 space-y-2">
        {example.steps.slice(0, shown).map((step, i) => (
          <li key={i} className="flex gap-3 rounded-xl bg-white p-3 text-lg">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sky-600 font-bold text-white"
            >
              {i + 1}
            </span>
            <span className="sr-only">Step {i + 1}: </span>
            <div className="min-w-0 grow">
              <PromptParts parts={[step] as PromptPart[]} size="md" />
            </div>
          </li>
        ))}
        {done ? (
          <li className="rounded-xl bg-green-100 p-3 text-xl font-bold text-green-900">
            The answer is <span className="font-mono">{example.answer}</span>.
          </li>
        ) : null}
      </ol>
      {done ? null : (
        <button
          type="button"
          onClick={() => setShown((n) => n + 1)}
          className="mt-3 min-h-12 rounded-xl bg-sky-700 px-5 py-2 text-lg font-bold text-white hover:bg-sky-800 focus:ring-4 focus:ring-sky-300 focus:outline-none"
        >
          {button}
        </button>
      )}
    </section>
  );
}
