import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { PromptPart } from '@mathscript/generators';
import { useAuth } from '../auth/auth';
import { FormError, TextField } from '../components/TextField';
import { Button, Card, LoadError, Loading, Notice } from '../components/ui';
import { errorsFromApi } from '../lib/forms';
import { PromptParts } from '../problems/ProblemView';
import { lookupWorksheetCode, useEnterResults, useWorksheetReview } from '../worksheets/api';
import { STATUS_LABEL } from '../worksheets/format';

/** T9.4: type the code printed at the bottom of a paper worksheet. */
export function ResultsLookupPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    if (!code.trim()) {
      setError('Enter the code from the bottom of the worksheet');
      return;
    }
    setPending(true);
    try {
      const { worksheetId } = await lookupWorksheetCode(code);
      navigate(`/results/${worksheetId}`);
    } catch (err) {
      const { fields, form } = errorsFromApi(err);
      setError(fields.code ?? form);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-slate-800">Enter paper results</h2>
      <Card>
        <form onSubmit={onSubmit} noValidate className="flex flex-wrap items-end gap-3">
          <div className="grow">
            <TextField
              label="Worksheet code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              error={error}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              hint="Printed at the bottom of the worksheet, like K7M2QX9P."
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? 'Finding…' : 'Find worksheet'}
          </Button>
        </form>
      </Card>
    </div>
  );
}

/** T9.4: mark each problem ✓ or ✗ on one screen; each mark updates the student's mastery. */
export function EnterResultsPage() {
  const { worksheetId = '' } = useParams();
  const { auth } = useAuth();
  const review = useWorksheetReview(worksheetId);
  const enter = useEnterResults(worksheetId);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  if (review.isPending) return <Loading />;
  if (review.error) return <LoadError error={review.error} retry={() => review.refetch()} />;
  const ws = review.data.worksheet;
  const role = auth?.kind === 'user' ? auth.user.role : null;
  const open = ws.items.filter((i) => !i.attempt);
  const blocked =
    ws.mode !== 'paper'
      ? 'Students answer this worksheet on screen, so there’s nothing to enter.'
      : ws.status === 'cancelled'
        ? 'This worksheet was cancelled.'
        : role === 'parent' && ws.createdByRole !== 'parent'
          ? 'Your child’s teacher enters results for this worksheet.'
          : null;
  const marked = Object.keys(marks).length;

  function save() {
    setError(undefined);
    enter.mutate(
      { marks: Object.entries(marks).map(([itemId, isCorrect]) => ({ itemId, isCorrect })) },
      {
        onSuccess: (res) => {
          setMarks({});
          const w = res.worksheet;
          setNotice(
            w.status === 'completed'
              ? `Saved. ${w.correct} of ${w.total} right.`
              : `Saved ${marked} ${marked === 1 ? 'result' : 'results'}.`,
          );
        },
        onError: (err) => setError(errorsFromApi(err).form),
      },
    );
  }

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
        <h2 className="text-2xl font-bold text-slate-800">
          {ws.student.firstName} {ws.student.lastInitial}. · {ws.skills.join(', ')}
        </h2>
        <p className="mt-1 text-slate-600">
          {STATUS_LABEL[ws.status]} · {ws.correct} of {ws.answered} marked right · code{' '}
          <span className="font-mono">{ws.shortCode}</span>
        </p>
        {blocked ? <p className="mt-3 font-medium text-slate-700">{blocked}</p> : null}
        {!blocked && open.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              variant="secondary"
              onClick={() =>
                setMarks(Object.fromEntries(open.map((i) => [i.id, marks[i.id] ?? true])))
              }
            >
              Mark the rest right
            </Button>
            <Link
              to={`/print/worksheets/${ws.id}/key`}
              className="self-center text-sm font-semibold text-indigo-700 hover:underline"
            >
              Answer key
            </Link>
          </div>
        ) : null}
      </Card>
      {notice ? <Notice>{notice}</Notice> : null}
      <FormError message={error} />

      <ol className="space-y-3" aria-label="Problems">
        {ws.items.map((item) => {
          const mark = marks[item.id];
          return (
            <li key={item.id}>
              <Card className="flex items-center gap-3 sm:gap-4">
                <span className="w-8 shrink-0 text-lg font-bold text-slate-700">
                  {item.position}.
                </span>
                <div className="min-w-0 grow">
                  <PromptParts parts={item.prompt as PromptPart[]} size="md" />
                  <p className="mt-1 text-slate-600">
                    Answer:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {item.correctAnswer}
                    </span>
                  </p>
                </div>
                {item.attempt ? (
                  <span
                    className={`text-lg font-semibold ${item.attempt.isCorrect ? 'text-green-700' : 'text-red-700'}`}
                  >
                    {item.attempt.isCorrect ? '✓ Right' : '✗ Wrong'}
                  </span>
                ) : blocked ? null : (
                  <div
                    role="group"
                    aria-label={`Problem ${item.position}`}
                    className="flex shrink-0 gap-2"
                  >
                    <MarkButton
                      label="Right"
                      symbol="✓"
                      pressed={mark === true}
                      tone="green"
                      onClick={() => setMarks((m) => ({ ...m, [item.id]: true }))}
                    />
                    <MarkButton
                      label="Wrong"
                      symbol="✗"
                      pressed={mark === false}
                      tone="red"
                      onClick={() => setMarks((m) => ({ ...m, [item.id]: false }))}
                    />
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ol>

      {!blocked && open.length > 0 ? (
        <div className="sticky bottom-4 flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-md ring-1 ring-slate-200">
          <span className="text-slate-600">
            {marked} of {open.length} marked
          </span>
          <Button onClick={save} disabled={marked === 0 || enter.isPending}>
            {enter.isPending ? 'Saving…' : 'Save results'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function MarkButton({
  label,
  symbol,
  pressed,
  tone,
  onClick,
}: {
  label: string;
  symbol: string;
  pressed: boolean;
  tone: 'green' | 'red';
  onClick: () => void;
}) {
  const on =
    tone === 'green'
      ? 'bg-green-600 text-white ring-green-600'
      : 'bg-red-600 text-white ring-red-600';
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={`flex h-12 min-w-12 items-center justify-center rounded-xl px-3 text-xl font-bold ring-2 focus:ring-4 focus:outline-none ${
        pressed ? on : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
      }`}
    >
      <span aria-hidden="true">{symbol}</span>
    </button>
  );
}
