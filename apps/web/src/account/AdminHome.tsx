import { useState, type FormEvent } from 'react';
import { emailSchema, type AdminDeletionRequestInput } from '@mathscript/shared';
import { TextField } from '../components/TextField';
import { Button, Card, LoadError, Loading, Notice } from '../components/ui';
import { adminDeletion, useAdminUserLookup } from './api';
import { DeletionFlow } from './DeletionFlow';

/**
 * T12.10 admin support tool: find an account by email, then delete it or a linked child. The code
 * is emailed to the account holder, who reads it back to support; the admin never chooses where it
 * goes.
 */
export function AdminHome() {
  const [input, setInput] = useState('');
  const [email, setEmail] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string>();
  const [target, setTarget] = useState<{ label: string; request: AdminDeletionRequestInput }>();
  const [done, setDone] = useState<string>();
  const lookup = useAdminUserLookup(email);

  function onSearch(event: FormEvent) {
    event.preventDefault();
    const parsed = emailSchema.safeParse(input);
    if (!parsed.success) {
      setInputError(parsed.error.issues[0]?.message);
      return;
    }
    setInputError(undefined);
    setTarget(undefined);
    setDone(undefined);
    setEmail(parsed.data);
  }

  const user = lookup.data?.user;
  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-slate-800">Support: deletion requests</h2>
      <Card>
        <form className="flex flex-wrap items-end gap-3" onSubmit={onSearch} noValidate>
          <div className="min-w-0 flex-1">
            <TextField
              label="Account email"
              type="email"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              error={inputError}
            />
          </div>
          <Button type="submit">Find</Button>
        </form>
      </Card>

      {done ? <Notice>{done}</Notice> : null}
      {lookup.isFetching ? <Loading /> : null}
      {lookup.error ? <LoadError error={lookup.error} /> : null}
      {email && lookup.data && !user ? (
        <p className="text-slate-600">No account uses {email}.</p>
      ) : null}

      {user && !done ? (
        <Card>
          <h3 className="text-lg font-bold text-slate-800">
            {user.displayName} <span className="font-normal text-slate-500">({user.role})</span>
          </h3>
          <p className="break-all text-slate-600">{user.email}</p>
          {target ? (
            <div className="mt-4 space-y-3">
              <p className="font-semibold text-slate-800">{target.label}</p>
              <DeletionFlow
                key={target.label}
                endpoints={adminDeletion(target.request)}
                actionLabel="Confirm deletion"
                codeHint={(sentTo) => (
                  <>
                    We emailed a 6-digit code to {sentTo}. Ask the account holder to read it to you.
                  </>
                )}
                onDeleted={() => {
                  setDone(`Done: ${target.label.toLowerCase()}.`);
                  void lookup.refetch();
                }}
              />
              <Button variant="quiet" size="sm" onClick={() => setTarget(undefined)}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {user.role === 'parent' ? (
                <ul className="space-y-2" aria-label="Linked children">
                  {user.children.length === 0 ? (
                    <li className="text-slate-500">No linked children.</li>
                  ) : null}
                  {user.children.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {c.firstName} {c.lastInitial}.
                      </span>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() =>
                          setTarget({
                            label: `Delete ${c.firstName} ${c.lastInitial}.’s data`,
                            request: { target: 'student', studentId: c.id, parentUserId: user.id },
                          })
                        }
                      >
                        Delete {c.firstName}’s data
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {user.role !== 'admin' ? (
                <Button
                  variant="danger"
                  onClick={() =>
                    setTarget({
                      label: `Delete ${user.displayName}’s account`,
                      request: { target: 'account', userId: user.id },
                    })
                  }
                >
                  Delete this account
                </Button>
              ) : (
                <p className="text-slate-500">Admin accounts are removed by an operator.</p>
              )}
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
