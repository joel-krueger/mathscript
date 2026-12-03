import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { PromptPart } from '@mathscript/generators';
import type { TeacherFlag } from '@mathscript/shared';
import { FormError } from '../components/TextField';
import { Button, Card, LoadError, Loading, Notice } from '../components/ui';
import { errorsFromApi } from '../lib/forms';
import { PromptParts } from '../problems/ProblemView';
import { formatDate } from '../worksheets/format';
import {
  EASIER_PRACTICE_COUNT,
  useAcknowledgeFlag,
  useAssignEasierPractice,
  useFlags,
  useResolveFlag,
} from './api';

const STATUS_CHIP: Record<TeacherFlag['status'], { label: string; className: string }> = {
  open: { label: 'New', className: 'bg-rose-100 text-rose-800' },
  acknowledged: { label: 'Seen', className: 'bg-amber-100 text-amber-900' },
  resolved: { label: 'Resolved', className: 'bg-emerald-100 text-emerald-800' },
};

/** T10.5: flags across the teacher's classes; work each one through to resolved. */
export function FlagInboxPage() {
  const [tab, setTab] = useState<'unresolved' | 'resolved'>('unresolved');
  const flags = useFlags(tab);
  const [notice, setNotice] = useState<string>();

  return (
    <div className="space-y-6">
      <div>
        <Link to="/teacher" className="font-semibold text-indigo-600 hover:underline">
          ← Your classes
        </Link>
        <h2 className="mt-2 text-2xl font-bold text-slate-800">Flags</h2>
        <p className="mt-1 text-slate-600">
          A flag means a student is still having trouble with a skill after its lesson.
        </p>
      </div>
      <div className="flex gap-2" role="group" aria-label="Show">
        {(
          [
            ['unresolved', 'Needs attention'],
            ['resolved', 'Resolved'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={tab === value ? 'primary' : 'secondary'}
            aria-pressed={tab === value}
            onClick={() => {
              setTab(value);
              setNotice(undefined);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      {notice ? <Notice>{notice}</Notice> : null}
      {flags.isPending ? (
        <Loading />
      ) : flags.error ? (
        <LoadError error={flags.error} retry={() => flags.refetch()} />
      ) : flags.data.flags.length === 0 ? (
        <Card>
          <p className="text-slate-700">
            {tab === 'unresolved'
              ? 'No flags right now. Everyone is on track.'
              : 'No resolved flags yet.'}
          </p>
        </Card>
      ) : (
        <ul className="space-y-4" aria-label={tab === 'unresolved' ? 'Flags' : 'Resolved flags'}>
          {flags.data.flags.map((flag) => (
            <FlagCard key={flag.id} flag={flag} onNotice={setNotice} />
          ))}
        </ul>
      )}
    </div>
  );
}

function FlagCard({ flag, onNotice }: { flag: TeacherFlag; onNotice: (n: string) => void }) {
  const [open, setOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const acknowledge = useAcknowledgeFlag();
  const resolve = useResolveFlag();
  const easier = useAssignEasierPractice();
  const detailsId = useId();
  const noteId = useId();
  const name = `${flag.student.firstName} ${flag.student.lastInitial}.`;
  const chip = STATUS_CHIP[flag.status];
  const busy = acknowledge.isPending || resolve.isPending || easier.isPending;
  const fail = (err: unknown) => setError(errorsFromApi(err).form ?? 'Something went wrong.');

  return (
    <li className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold text-slate-800">
            {name} · {flag.skill.name}
          </h3>
          <p className="text-sm text-slate-500">
            {flag.class.name} · flagged {formatDate(flag.createdAt)}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold ${chip.className}`}
        >
          {chip.label}
        </span>
      </div>
      <p className="mt-2 text-slate-700">{flag.reason}</p>
      {flag.status === 'resolved' ? (
        <p className="mt-2 text-sm text-slate-600">
          Resolved {flag.resolvedAt ? formatDate(flag.resolvedAt) : ''}
          {flag.resolvedBy ? ` by ${flag.resolvedBy.displayName}` : ''}
          {flag.note ? (
            <>
              : <q>{flag.note}</q>
            </>
          ) : null}
        </p>
      ) : null}

      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((o) => !o)}
        className="mt-3 text-sm font-semibold text-indigo-600 hover:underline"
      >
        {open ? 'Hide' : 'Show'} recent wrong answers ({flag.recentWrong.length})
      </button>
      {open ? (
        <div id={detailsId} className="mt-3">
          {flag.recentWrong.length === 0 ? (
            <p className="text-sm text-slate-600">No wrong answers on record.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-slate-500">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-semibold">
                    Problem
                  </th>
                  <th scope="col" className="py-1 pr-3 font-semibold">
                    {flag.student.firstName} said
                  </th>
                  <th scope="col" className="py-1 font-semibold">
                    Correct
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {flag.recentWrong.map((w, i) => (
                  <tr key={i} className="align-top">
                    <td className="py-2 pr-3">
                      <PromptParts parts={w.prompt as PromptPart[]} size="md" />
                    </td>
                    <td className="py-2 pr-3 font-mono text-rose-700">
                      {w.response ?? (w.source === 'paper' ? 'marked wrong (paper)' : '—')}
                    </td>
                    <td className="py-2 font-mono text-emerald-700">{w.correctAnswer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      {flag.status !== 'resolved' ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setError(undefined);
                easier.mutate(flag, {
                  onSuccess: () =>
                    onNotice(
                      `Assigned ${EASIER_PRACTICE_COUNT} easier ${flag.skill.name} problems to ${name}`,
                    ),
                  onError: fail,
                });
              }}
            >
              Assign easier practice
            </Button>
            {flag.status === 'open' ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setError(undefined);
                  acknowledge.mutate(flag.id, { onError: fail });
                }}
              >
                Mark as seen
              </Button>
            ) : null}
            {!resolving ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setResolving(true)}
              >
                Resolve…
              </Button>
            ) : null}
          </div>
          {resolving ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                setError(undefined);
                resolve.mutate(
                  { id: flag.id, note },
                  {
                    onSuccess: () => onNotice(`Resolved the flag for ${name}`),
                    onError: fail,
                  },
                );
              }}
            >
              <label htmlFor={noteId} className="block text-sm font-semibold text-slate-700">
                Note (optional)
              </label>
              <textarea
                id={noteId}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="What helped?"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 focus:outline-none"
              />
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={busy}>
                  {resolve.isPending ? 'Resolving…' : 'Resolve flag'}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setResolving(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}
          <FormError message={error} />
        </div>
      ) : null}
    </li>
  );
}
