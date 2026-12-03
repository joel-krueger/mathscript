import type { PromptPart } from '@mathscript/generators';
import type { ReviewWorksheet } from '@mathscript/shared';
import { PromptParts } from '../problems/ProblemView';

/**
 * T9.1/T9.2: one worksheet laid out for paper: name and date lines, a two-column grid of
 * numbered problems with room to answer, and the short code in the footer for entering results.
 * With `withKey`, the answers are filled in.
 */
export function PrintableWorksheet({
  worksheet,
  withKey,
}: {
  worksheet: ReviewWorksheet;
  withKey: boolean;
}) {
  return (
    <article
      className="printable-worksheet mx-auto bg-white p-8 text-slate-900 shadow-sm ring-1 ring-slate-200 print:p-0 print:shadow-none print:ring-0"
      aria-label={`${withKey ? 'Answer key' : 'Worksheet'} for ${worksheet.student.firstName} ${worksheet.student.lastInitial}.`}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b-2 border-slate-800 pb-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            MathScript{withKey ? ' · Answer key' : ''} · code{' '}
            <span className="font-mono tracking-wider text-slate-900 normal-case">
              {worksheet.shortCode}
            </span>
          </p>
          <h2 className="text-xl font-bold">{worksheet.skills.join(', ')}</h2>
        </div>
        <div className="flex gap-6 text-lg">
          <p>
            Name:{' '}
            <span className="inline-block min-w-40 border-b border-slate-800 px-1">
              {worksheet.student.firstName} {worksheet.student.lastInitial}.
            </span>
          </p>
          <p>
            Date: <span className="inline-block w-32 border-b border-slate-800" />
          </p>
        </div>
      </header>

      <ol className="mt-6 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 print:grid-cols-2">
        {worksheet.items.map((item) => (
          <li key={item.id} className="flex gap-3 break-inside-avoid">
            <span className="w-7 shrink-0 text-lg font-bold">{item.position}.</span>
            <div className="min-w-0 grow">
              <PromptParts parts={item.prompt as PromptPart[]} size="md" />
              <p className="mt-3 flex items-end gap-2 text-lg">
                <span className="text-slate-600">Answer:</span>
                <span className="inline-block min-h-8 min-w-28 grow border-b border-slate-800 px-1 font-mono">
                  {withKey ? (
                    <span className="font-bold text-red-700">{item.correctAnswer}</span>
                  ) : null}
                </span>
              </p>
            </div>
          </li>
        ))}
      </ol>

      <footer className="mt-8 flex justify-between border-t border-slate-300 pt-2 text-sm text-slate-600">
        <span>
          {worksheet.total} problems
          {worksheet.dueAt ? ` · due ${new Date(worksheet.dueAt).toLocaleDateString()}` : ''}
        </span>
        <span>
          Code{' '}
          <span className="font-mono font-bold tracking-wider text-slate-900">
            {worksheet.shortCode}
          </span>
        </span>
      </footer>
    </article>
  );
}
