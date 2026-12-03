import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { DELETION_CODE_PATTERN, type DeletionCodeResponse } from '@mathscript/shared';
import { FormError, TextField } from '../components/TextField';
import { Button } from '../components/ui';
import { errorsFromApi } from '../lib/forms';
import type { DeletionEndpoints } from './api';

interface Props {
  endpoints: DeletionEndpoints;
  /** What will be deleted, for the button ("Delete Amara’s data"). */
  actionLabel: string;
  /** Shown above the code box, e.g. who to ask for the code. */
  codeHint?: (sentTo: string) => ReactNode;
  onDeleted: () => void;
}

/**
 * T12.10: the two-step deletion. Step 1 emails a 6-digit code; step 2 takes the code and deletes.
 * Nothing is deleted until the code is entered.
 */
export function DeletionFlow({ endpoints, actionLabel, codeHint, onDeleted }: Props) {
  const [request, setRequest] = useState<DeletionCodeResponse>();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const [formError, setFormError] = useState<string>();

  const send = useMutation({
    mutationFn: endpoints.requestCode,
    onSuccess: (res) => {
      setRequest(res);
      setFormError(undefined);
    },
    onError: (err) => setFormError(errorsFromApi(err).form),
  });
  const confirm = useMutation({
    mutationFn: (c: string) => endpoints.confirm(c, request!),
    onSuccess: onDeleted,
    onError: (err) => setFormError(errorsFromApi(err).form),
  });

  function onConfirm(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const value = code.trim();
    if (!DELETION_CODE_PATTERN.test(value)) {
      setCodeError('The code has 6 numbers');
      return;
    }
    setCodeError(undefined);
    confirm.mutate(value);
  }

  if (!request) {
    return (
      <div className="space-y-3">
        <FormError message={formError} />
        <Button onClick={() => send.mutate()} disabled={send.isPending}>
          {send.isPending ? 'Sending…' : 'Email a confirmation code'}
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={onConfirm} noValidate>
      <p role="status" className="text-slate-700">
        {codeHint ? codeHint(request.sentTo) : `We emailed a 6-digit code to ${request.sentTo}.`} It
        works for 30 minutes.
      </p>
      <FormError message={formError} />
      <TextField
        label="Code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        error={codeError}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={confirm.isPending}
          className="rounded-xl bg-red-700 px-4 py-2.5 font-semibold text-white hover:bg-red-800 focus:ring-4 focus:ring-red-200 focus:outline-none disabled:opacity-60"
        >
          {confirm.isPending ? 'Deleting…' : actionLabel}
        </button>
        <Button variant="quiet" onClick={() => send.mutate()} disabled={send.isPending}>
          Send a new code
        </Button>
      </div>
    </form>
  );
}
