import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../auth/auth';
import { Card, LoadError, Loading, Notice } from '../components/ui';
import { useChildren } from '../classes/api';
import { accountDeletion, childDeletion, useSignedOutAfterDeletion } from './api';
import { DeletionFlow } from './DeletionFlow';

const backLink = 'text-sm font-semibold text-indigo-600 hover:underline';

/** T12.10: a teacher's or parent's account page, with "Delete my account". */
export function AccountPage() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const signedOut = useSignedOutAfterDeletion();
  if (auth?.kind !== 'user') return null;
  const isParent = auth.user.role === 'parent';
  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-slate-800">Your account</h2>
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <dt className="text-slate-500">Name</dt>
          <dd className="text-slate-800">{auth.user.displayName}</dd>
          <dt className="text-slate-500">Email</dt>
          <dd className="break-all text-slate-800">{auth.user.email}</dd>
        </dl>
        <p className="mt-4 text-sm">
          <Link to="/forgot-password" className={backLink}>
            Change your password
          </Link>
        </p>
      </Card>
      <Card className="ring-red-200">
        <h3 className="text-lg font-bold text-slate-800">Delete your account</h3>
        <p className="mt-2 text-slate-600">
          This permanently deletes your sign-in and your links to{' '}
          {isParent ? 'your children' : 'your classes'}.{' '}
          {isParent
            ? 'Your children’s practice stays with their school. To delete a child’s data too, do that first from their card.'
            : 'Worksheets you assigned stay with your students. If you’re the only teacher of a class that still has students, add a co-teacher or remove the students first.'}
        </p>
        <div className="mt-4">
          <DeletionFlow
            endpoints={accountDeletion}
            actionLabel="Delete my account"
            onDeleted={() => {
              signedOut();
              navigate('/account-deleted', { replace: true });
            }}
          />
        </div>
      </Card>
    </div>
  );
}

export function AccountDeletedPage() {
  return (
    <Card>
      <h2 className="text-2xl font-bold text-slate-800">Account deleted</h2>
      <p className="mt-2 text-slate-600">Your MathScript account has been deleted.</p>
    </Card>
  );
}

/** T12.10: a parent deletes a linked child's data (`/parent/children/:studentId/delete`). */
export function DeleteChildPage() {
  const { studentId = '' } = useParams();
  const children = useChildren();
  const [done, setDone] = useState<string>();

  if (done) {
    return (
      <div className="space-y-4">
        <Notice>{done}’s data has been deleted.</Notice>
        <Link to="/parent" className={backLink}>
          Back to your children
        </Link>
      </div>
    );
  }
  if (children.isPending) return <Loading />;
  if (children.error) return <LoadError error={children.error} retry={children.refetch} />;
  const child = children.data.children.find((c) => c.id === studentId);
  if (!child) return <LoadError error={new Error('That child isn’t linked to your account.')} />;

  return (
    <div className="space-y-6">
      <Link to="/parent" className={backLink}>
        ← Your children
      </Link>
      <h2 className="text-2xl font-bold text-slate-800">Delete {child.firstName}’s data</h2>
      <Card className="ring-red-200">
        <p className="text-slate-700">
          This permanently deletes everything MathScript has about {child.firstName}: their profile,
          class memberships, every worksheet and answer, their progress, and their links to parents.
          Their teacher will no longer see them. <strong>This can’t be undone.</strong>
        </p>
        <p className="mt-2 text-slate-600">
          To make sure it’s you, we’ll email a code to your address first.
        </p>
        <div className="mt-4">
          <DeletionFlow
            endpoints={childDeletion(child.id)}
            actionLabel={`Delete ${child.firstName}’s data`}
            onDeleted={() => {
              void children.refetch();
              setDone(child.firstName);
            }}
          />
        </div>
      </Card>
    </div>
  );
}
