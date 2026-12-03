import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { redeemInviteSchema } from '@mathscript/shared';
import { useRedeemInvite } from '../../classes/api';
import { FormError, TextField } from '../../components/TextField';
import { Button, Card } from '../../components/ui';
import { errorsFromApi, fieldErrorsFromIssues } from '../../lib/forms';

/** T3.8: a parent redeems a teacher's invite code. */
export function AddChildPage() {
  const navigate = useNavigate();
  const redeem = useRedeemInvite();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = redeemInviteSchema.safeParse({ code });
    if (!parsed.success) return setError(fieldErrorsFromIssues(parsed.error.issues).code);
    setError(undefined);
    redeem.mutate(parsed.data.code, {
      onSuccess: () => navigate('/parent'),
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setError(fields.code);
        setFormError(form);
      },
    });
  }

  return (
    <Card className="mx-auto max-w-md">
      <Link to="/parent" className="text-sm font-semibold text-indigo-700 hover:underline">
        ← Back
      </Link>
      <h2 className="mt-3 text-2xl font-bold text-slate-800">Add a child</h2>
      <p className="mt-2 text-slate-600">Enter the invite code from your child’s teacher.</p>
      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
        <FormError message={formError} />
        <TextField
          label="Invite code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={error}
          placeholder="ABCD-EFGH"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <Button type="submit" className="w-full" disabled={redeem.isPending}>
          {redeem.isPending ? 'Adding…' : 'Add child'}
        </Button>
      </form>
    </Card>
  );
}
