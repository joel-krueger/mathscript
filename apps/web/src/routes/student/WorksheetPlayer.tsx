import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { PromptPart } from '@mathscript/generators';
import type {
  PromptPartJson,
  StudentItem,
  SubmitAnswerResponse,
  WorksheetCompletionSummary,
} from '@mathscript/shared';
import { AnswerInput } from '../../answers/AnswerInput';
import { LoadError, Loading } from '../../components/ui';
import { errorsFromApi } from '../../lib/forms';
import { useLesson } from '../../lessons/api';
import { LessonDialog } from '../../lessons/LessonDialog';
import { PromptParts } from '../../problems/ProblemView';
import { canSpeak, speak, speechForElement } from '../../problems/speech';
import {
  useCompleteWorksheet,
  usePractice,
  useStudentWorksheet,
  useSubmitAnswer,
} from '../../worksheets/api';

type Recorded = Extract<SubmitAnswerResponse, { result: 'recorded' }>;

const bigButton =
  'min-h-14 rounded-2xl px-8 py-3 text-2xl font-bold focus:ring-4 focus:outline-none disabled:opacity-60';
const primaryButton = `${bigButton} bg-indigo-600 text-white hover:bg-indigo-700 focus:ring-indigo-300`;
const secondaryButton = `${bigButton} bg-white text-indigo-700 ring-2 ring-indigo-200 hover:bg-indigo-50 focus:ring-indigo-200`;

/** Route element: a fresh player (and its state) for each worksheet. */
export function WorksheetPlayerPage() {
  const { worksheetId = '' } = useParams();
  return <WorksheetPlayer key={worksheetId} worksheetId={worksheetId} />;
}

/** T8.3: one problem at a time, with feedback after each answer; resumes where the student left off. */
function WorksheetPlayer({ worksheetId }: { worksheetId: string }) {
  const query = useStudentWorksheet(worksheetId);
  // The item whose feedback is showing; cleared by "Next".
  const [feedback, setFeedback] = useState<{
    itemId: string;
    result: Recorded;
    response: string;
  }>();

  if (query.isPending) return <Loading />;
  if (query.error) return <LoadError error={query.error} retry={() => query.refetch()} />;
  const ws = query.data.worksheet;

  if (ws.mode === 'paper') {
    return (
      <Panel>
        <h2 className="text-3xl font-bold text-slate-800">This one is on paper</h2>
        <p className="mt-3 text-xl text-slate-600">Ask your teacher for the printed worksheet.</p>
        <HomeLink />
      </Panel>
    );
  }

  const shown = feedback
    ? ws.items.find((i) => i.id === feedback.itemId)
    : ws.items.find((i) => i.result === null);

  if (!shown || ws.status === 'completed') return <Completion worksheetId={ws.id} />;

  return (
    <div className="space-y-5">
      <Progress answered={ws.answered} total={ws.total} position={shown.position} />
      <ItemCard
        key={shown.id}
        worksheetId={ws.id}
        item={shown}
        feedback={feedback?.itemId === shown.id ? feedback : undefined}
        onRecorded={(result, response) => setFeedback({ itemId: shown.id, result, response })}
        onNext={() => setFeedback(undefined)}
        isLast={ws.answered >= ws.total}
      />
      <p className="text-center">
        <Link to="/student" className="text-lg font-semibold text-slate-500 hover:underline">
          Stop for now (your answers are saved)
        </Link>
      </p>
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200 sm:p-10">
      {children}
    </section>
  );
}

function HomeLink() {
  return (
    <Link to="/student" className={`${secondaryButton} mt-8 inline-block`}>
      Back home
    </Link>
  );
}

function Progress({
  answered,
  total,
  position,
}: {
  answered: number;
  total: number;
  position: number;
}) {
  return (
    <div>
      <p className="mb-2 text-lg font-semibold text-slate-600">
        Problem {position} of {total}
      </p>
      <div
        role="progressbar"
        aria-label="Problems done"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={answered}
        aria-valuetext={`${answered} of ${total} done`}
        className="h-4 overflow-hidden rounded-full bg-slate-200"
      >
        <div
          className="h-full rounded-full bg-indigo-500 transition-[width] duration-300"
          style={{ width: `${total ? (answered / total) * 100 : 0}%` }}
        />
      </div>
    </div>
  );
}

function ItemCard({
  worksheetId,
  item,
  feedback,
  onRecorded,
  onNext,
  isLast,
}: {
  worksheetId: string;
  item: StudentItem;
  feedback: { result: Recorded; response: string } | undefined;
  onRecorded: (result: Recorded, response: string) => void;
  onNext: () => void;
  isLast: boolean;
}) {
  const submit = useSubmitAnswer(worksheetId);
  const [response, setResponse] = useState('');
  const [hint, setHint] = useState<string>();
  // When this problem appeared (the card remounts per item), for time-on-problem.
  const [shownAt] = useState(() => Date.now());
  const promptRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  // T10.3: the skill's lesson, if it has one (Help button, and "Let's review!" after a struggle).
  const hasLesson = Boolean(useLesson(item.skillId).data);
  const [lessonOpen, setLessonOpen] = useState<'help' | 'review'>();
  const review = Boolean(feedback?.result.showLesson && hasLesson);

  useEffect(() => {
    if (feedback) nextRef.current?.focus();
  }, [feedback]);

  function check() {
    if (!response || submit.isPending || feedback) return;
    setHint(undefined);
    submit.mutate(
      { itemId: item.id, response, timeMs: Math.min(Date.now() - shownAt, 3_600_000) },
      {
        onSuccess: (res) => {
          if (res.result === 'invalid') setHint(res.message);
          else onRecorded(res, response);
        },
        onError: (err) => setHint(errorsFromApi(err).form ?? 'Something went wrong. Try again.'),
      },
    );
  }

  return (
    <section className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div ref={promptRef} className="min-w-0 grow" data-testid="prompt">
          <PromptParts parts={item.prompt as PromptPart[]} />
        </div>
        <div className="flex shrink-0 flex-col gap-2">
          {canSpeak() ? (
            <button
              type="button"
              onClick={() => promptRef.current && speak(speechForElement(promptRef.current))}
              className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-2xl ring-1 ring-amber-300 hover:bg-amber-200 focus:ring-4 focus:ring-amber-200 focus:outline-none"
              aria-label="Read aloud"
              title="Read aloud"
            >
              <span aria-hidden="true">🔊</span>
            </button>
          ) : null}
          {hasLesson ? (
            <button
              type="button"
              onClick={() => setLessonOpen('help')}
              className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-lg font-bold text-sky-800 ring-1 ring-sky-300 hover:bg-sky-200 focus:ring-4 focus:ring-sky-200 focus:outline-none"
              aria-label="Help: see the lesson"
              title="Help"
            >
              Help
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Feedback result={feedback.result} response={feedback.response} />
      ) : (
        <div className="mt-6 space-y-5">
          <AnswerInput
            input={item.input}
            value={response}
            onChange={(r) => {
              setResponse(r);
              setHint(undefined);
            }}
            onSubmit={check}
            disabled={submit.isPending}
          />
          {hint ? (
            <p
              role="alert"
              className="rounded-2xl bg-amber-50 p-4 text-center text-xl text-amber-900"
            >
              {hint}
            </p>
          ) : null}
        </div>
      )}

      <div className="mt-6 flex justify-center">
        {feedback ? (
          <button
            ref={nextRef}
            type="button"
            onClick={review ? () => setLessonOpen('review') : onNext}
            className={primaryButton}
          >
            {review ? 'Let’s review!' : isLast ? 'Finish' : 'Next'}
          </button>
        ) : (
          <button
            type="button"
            onClick={check}
            disabled={!response || submit.isPending}
            className={primaryButton}
          >
            {submit.isPending ? 'Checking…' : 'Check'}
          </button>
        )}
      </div>
      {lessonOpen ? (
        <LessonDialog
          skillId={item.skillId}
          heading={lessonOpen === 'review' ? 'Let’s review!' : 'Help'}
          closeLabel={
            lessonOpen === 'review' ? (isLast ? 'Finish' : 'Keep going') : 'Back to my problem'
          }
          onClose={() => {
            const wasReview = lessonOpen === 'review';
            setLessonOpen(undefined);
            if (wasReview) onNext();
          }}
        />
      ) : null}
    </section>
  );
}

function Feedback({ result, response }: { result: Recorded; response: string }) {
  if (result.isCorrect) {
    return (
      <div
        role="status"
        className="mt-6 rounded-2xl bg-green-50 p-5 text-center ring-1 ring-green-200"
      >
        <p className="text-3xl font-bold text-green-800">
          <span aria-hidden="true">✓ </span>Great job!
        </p>
        <p className="mt-1 text-xl text-green-900">
          <span className="font-mono">{response}</span> is right.
        </p>
      </div>
    );
  }
  return (
    <div role="status" className="mt-6 rounded-2xl bg-orange-50 p-5 ring-1 ring-orange-200">
      <p className="text-center text-3xl font-bold text-orange-800">Not quite</p>
      <p className="mt-1 text-center text-xl text-orange-950">
        You said <span className="font-mono">{response}</span>. The answer is{' '}
        <span className="font-mono font-bold">{result.correctAnswer}</span>.
      </p>
      {result.message ? (
        <p className="mt-1 text-center text-lg text-orange-900">{result.message}</p>
      ) : null}
      {result.explanation ? (
        <div className="mt-4 rounded-xl bg-white p-4">
          <PromptParts parts={result.explanation as PromptPartJson[] as PromptPart[]} size="md" />
        </div>
      ) : null}
    </div>
  );
}

/** T8.4: the celebration, the score, and any skills mastered. */
function Completion({ worksheetId }: { worksheetId: string }) {
  const complete = useCompleteWorksheet(worksheetId);
  const practice = usePractice();
  const navigate = useNavigate();
  const started = useRef(false);
  const [practiceError, setPracticeError] = useState<string>();

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    complete.mutate();
  }, [complete]);

  if (complete.isError) return <LoadError error={complete.error} retry={() => complete.mutate()} />;
  if (!complete.data) return <Loading />;
  const summary: WorksheetCompletionSummary = complete.data;

  return (
    <Panel>
      <p aria-hidden="true" className="text-7xl motion-safe:animate-bounce">
        🎉
      </p>
      <h2 className="mt-2 text-4xl font-bold text-indigo-600">You finished!</h2>
      <p className="mt-3 text-2xl text-slate-700">
        You got <strong>{summary.correct}</strong> of <strong>{summary.total}</strong> right.
      </p>
      {summary.newlyMastered.length ? (
        <div className="mx-auto mt-6 max-w-md rounded-2xl bg-amber-50 p-5 ring-1 ring-amber-200">
          <p className="text-2xl font-bold text-amber-900">
            <span aria-hidden="true">⭐ </span>New skill
            {summary.newlyMastered.length > 1 ? 's' : ''} mastered!
          </p>
          <ul className="mt-2 text-xl text-amber-950">
            {summary.newlyMastered.map((s) => (
              <li key={s.skillId}>{s.name}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {summary.skills.length > 1 ? (
        <ul
          className="mx-auto mt-6 max-w-md space-y-1 text-left text-lg text-slate-700"
          aria-label="By skill"
        >
          {summary.skills.map((s) => (
            <li key={s.skillId} className="flex justify-between gap-4">
              <span>{s.name}</span>
              <span className="font-semibold">
                {s.correct} of {s.total}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-8 flex flex-wrap justify-center gap-4">
        <button
          type="button"
          className={primaryButton}
          disabled={practice.isPending}
          onClick={() =>
            practice.mutate(undefined, {
              onSuccess: (res) => navigate(`/student/worksheets/${res.worksheet.id}`),
              onError: (err) => setPracticeError(errorsFromApi(err).form),
            })
          }
        >
          Keep practicing
        </button>
        <Link to="/student" className={secondaryButton}>
          Back home
        </Link>
      </div>
      {practiceError ? (
        <p role="alert" className="mt-4 text-xl text-slate-600">
          {practiceError}
        </p>
      ) : null}
    </Panel>
  );
}
