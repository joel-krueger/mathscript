import { useNavigate } from 'react-router';
import { useAuth, useLogout } from '../auth/auth';

// Placeholder home pages for each role. Real content arrives in later phases (P3 rosters,
// P8 student UI, P11 dashboards).

function Placeholder({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
      <h2 className="text-2xl font-bold text-slate-800">{title}</h2>
      <div className="mt-3 text-slate-600">{children}</div>
    </section>
  );
}

export function TeacherHome() {
  const { auth } = useAuth();
  const name = auth?.kind === 'user' ? auth.user.displayName : '';
  return (
    <Placeholder title={`Welcome, ${name}`}>
      <p>Your classes will appear here.</p>
    </Placeholder>
  );
}

export function ParentHome() {
  const { auth } = useAuth();
  const name = auth?.kind === 'user' ? auth.user.displayName : '';
  return (
    <Placeholder title={`Welcome, ${name}`}>
      <p>Your children will appear here once you add them with a code from their teacher.</p>
    </Placeholder>
  );
}

export function AdminHome() {
  return (
    <Placeholder title="Admin">
      <p>Support tools will appear here.</p>
    </Placeholder>
  );
}

/** Student home. "I'm done" signs out (shared classroom devices); the class code stays remembered. */
export function StudentHome() {
  const { auth } = useAuth();
  const logout = useLogout();
  const navigate = useNavigate();
  if (auth?.kind !== 'student') return null;
  return (
    <section className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200 sm:p-10">
      <h2 className="text-4xl font-bold text-indigo-600">Hi, {auth.student.firstName}!</h2>
      <p className="mt-2 text-xl text-slate-600">{auth.className}</p>
      <p className="mt-8 text-lg text-slate-500">Your worksheets will show up here.</p>
      <button
        type="button"
        onClick={() =>
          logout.mutate(undefined, {
            onSuccess: () => navigate('/student/login', { replace: true }),
          })
        }
        className="mt-10 rounded-2xl bg-slate-200 px-8 py-4 text-2xl font-bold text-slate-700 hover:bg-slate-300 focus:ring-4 focus:ring-slate-300 focus:outline-none"
      >
        I’m done
      </button>
    </section>
  );
}
