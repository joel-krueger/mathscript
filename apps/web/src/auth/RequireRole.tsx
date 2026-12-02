import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { HOME_PATH, loginPathFor, roleOf, useAuth, type Role } from './auth';

/**
 * Renders its children only for a signed-in user with one of the given roles. Signed-out visitors
 * go to the right login page (remembering where they were headed); signed-in users with another
 * role go to their own home page.
 */
export function RequireRole({ role, children }: { role: Role | Role[]; children: ReactNode }) {
  const { auth, isLoading, error, refetch } = useAuth();
  const location = useLocation();
  const roles = Array.isArray(role) ? role : [role];

  if (isLoading) {
    return (
      <p role="status" className="text-slate-500">
        Loading…
      </p>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">
        <p>We couldn’t check whether you’re signed in. {error.message}</p>
        <button type="button" className="mt-2 font-semibold underline" onClick={() => refetch()}>
          Try again
        </button>
      </div>
    );
  }
  if (!auth) {
    const first = roles[0] ?? 'teacher';
    return <Navigate to={loginPathFor(first)} replace state={{ from: location.pathname }} />;
  }
  if (!roles.includes(roleOf(auth))) {
    return <Navigate to={HOME_PATH[roleOf(auth)]} replace />;
  }
  return <>{children}</>;
}
