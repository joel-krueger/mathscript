import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { PromptPart } from '@mathscript/generators';
import { Button, Card, LoadError, Loading } from '../../components/ui';
import { errorsFromApi } from '../../lib/forms';
import { PromptParts } from '../../problems/ProblemView';
import { useCancelWorksheet, useWorksheetReview } from '../../worksheets/api';
import { SOURCE_LABEL, STATUS_LABEL, formatDate, formatSeconds } from '../../worksheets/format';

/** T7.11: one student's worksheet with their answers, the right answers, and times. */
export function WorksheetReviewPage() {
  const { worksheetId = '' } = useParams();
  const review = useWorksheetReview(worksheetId);
  const cancel = useCancelWorksheet();
  const [error, setError] = useState<string>();

  if (review.isPending) return <Loading />;
  if (review.error) return <LoadError error={review.error} retry={() => review.refetch()} />;
  const ws = review.data.worksheet;
  const open = ws.status === 'assigned' || ws.status === 'in_progress';

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => history.back()}
        className="text-sm font-semibold text-indigo-700 hover:underline"
      >
        ← Back
      </button>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-800">
              {ws.student.firstName} {ws.student.lastInitial}.
            </h2>
            <p className="text-slate-600">
              {ws.skills.join(', ')} · {SOURCE_LABEL[ws.source]} ·{' '}
              {ws.mode === 'paper' ? 'Paper' : 'On screen'}
            </p>
            <p className="text-sm text-slate-500">
              {STATUS_LABEL[ws.status]} · {ws.correct} of {ws.total} right
              {ws.answered < ws.total ? ` · ${ws.total - ws.answered} unanswered` : ''} · assigned{' '}
              {formatDate(ws.createdAt)}
              {ws.completedAt ? ` · finished ${formatDate(ws.completedAt)}` : ''} · code{' '}
              <span className="font-mono">{ws.shortCode}</span>
            </p>
          </div>
          {open ? (
            <Button
              size="sm"
              variant="danger"
              disabled={cancel.isPending}
              onClick={() =>
                cancel.mutate(ws.id, { onError: (err) => setError(errorsFromApi(err).form) })
              }
            >
              Cancel worksheet
            </Button>
          ) : null}
        </div>
        {ws.mode === 'paper' ? (
          <p className="mt-3 flex flex-wrap gap-x-5 text-sm font-semibold text-indigo-700">
            <Link to={`/print/worksheets/${ws.id}`} className="hover:underline">
              Print
            </Link>
            <Link to={`/print/worksheets/${ws.id}/key`} className="hover:underline">
              Answer key
            </Link>
            {open ? (
              <Link to={`/results/${ws.id}`} className="hover:underline">
                Enter results
              </Link>
            ) : null}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-red-700">
            {error}
          </p>
        ) : null}
      </Card>

      <ol className="space-y-4" aria-label="Problems">
        {ws.items.map((item) => (
          <li key={item.id}>
            <Card>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-slate-500">
                <span className="font-semibold text-slate-700">
                  {item.position}. {item.skill.name}
                </span>
                <span>
                  Level {item.difficulty}
                  {item.isReview ? ' · review' : ''}
                </span>
              </div>
              <div className="mt-2">
                <PromptParts parts={item.prompt as PromptPart[]} size="md" />
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                <dt className="text-slate-500">Answer</dt>
                <dd className="font-mono">{item.correctAnswer}</dd>
                <dt className="text-slate-500">Student</dt>
                <dd>
                  {item.attempt ? (
                    <span
                      className={
                        item.attempt.isCorrect
                          ? 'font-semibold text-green-700'
                          : 'font-semibold text-red-700'
                      }
                    >
                      {item.attempt.response ??
                        (item.attempt.isCorrect ? 'marked right' : 'marked wrong')}{' '}
                      {item.attempt.isCorrect ? '✓' : '✗'}
                    </span>
                  ) : (
                    <span className="text-slate-400">not answered</span>
                  )}
                </dd>
                <dt className="text-slate-500">Time</dt>
                <dd>{formatSeconds(item.attempt?.timeMs ?? null)}</dd>
              </dl>
            </Card>
          </li>
        ))}
      </ol>
      <p>
        <Link to="/teacher" className="text-sm font-semibold text-indigo-700 hover:underline">
          All classes
        </Link>
      </p>
    </div>
  );
}
