import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router';
import { useAuth, useLogout } from './auth/auth';
import { RequireRole } from './auth/RequireRole';
import { HomePage } from './routes/HomePage';
import { StudentHome } from './routes/HomePages';
import { AdminHome } from './account/AdminHome';
import { AccountDeletedPage, AccountPage, DeleteChildPage } from './account/AccountPages';
import { ForgotPasswordPage, ResetPasswordPage } from './account/PasswordResetPages';
import { AddChildPage } from './routes/parent/AddChildPage';
import { ParentHome } from './routes/parent/ParentHome';
import { ClassPage } from './routes/teacher/ClassPage';
import { CreateWorksheetPage } from './routes/teacher/CreateWorksheetPage';
import { WorksheetReviewPage } from './routes/teacher/WorksheetReviewPage';
import { LoginCards } from './routes/teacher/LoginCards';
import { TeacherHome } from './routes/teacher/TeacherHome';
import { LoginPage } from './routes/LoginPage';
import { NotFoundPage } from './routes/NotFoundPage';
import { RegisterPage } from './routes/RegisterPage';
import { LessonPage } from './lessons/LessonPage';
import { FlagInboxPage } from './flags/FlagInboxPage';
import { ClassDashboardPage } from './reports/ClassDashboardPage';
import { ClassProgressPage } from './reports/ClassProgressPage';
import { StudentReportPage } from './reports/StudentReportPage';
import { useFlags } from './flags/api';
import { SkillCatalogPage } from './routes/SkillCatalogPage';
import { StudentLoginPage } from './routes/StudentLoginPage';
import { WorksheetPlayerPage } from './routes/student/WorksheetPlayer';
import { PrintBatchPage, PrintWorksheetPage } from './print/PrintPages';
import { EnterResultsPage, ResultsLookupPage } from './print/ResultsPages';
import { ChildPracticePage, NewChildWorksheetPage } from './routes/parent/ChildPracticePage';
import { Loading } from './components/ui';

// T5.12: the generator playground exists only in development builds. In a production build
// `import.meta.env.DEV` is false, so the route and its lazy import are dropped.
const GeneratorPlayground = import.meta.env.DEV
  ? lazy(() =>
      import('./dev/GeneratorPlayground').then((m) => ({ default: m.GeneratorPlayground })),
    )
  : null;
const AnswerInputsDemo = import.meta.env.DEV
  ? lazy(() => import('./dev/AnswerInputsDemo').then((m) => ({ default: m.AnswerInputsDemo })))
  : null;

/** Header account area: the adult's name and "Sign out", or a "Sign in" link. */
function AccountMenu() {
  const { auth, isLoading } = useAuth();
  const logout = useLogout();
  const navigate = useNavigate();
  if (isLoading || auth?.kind === 'student') return null;
  if (!auth) {
    return (
      <Link to="/login" className="font-semibold text-indigo-600 hover:underline">
        Sign in
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-4 text-sm">
      {auth.user.role === 'teacher' ? <FlagsLink /> : null}
      <Link to="/skills" className="font-semibold text-indigo-600 hover:underline">
        Skills
      </Link>
      {auth.user.role === 'admin' ? (
        <span className="hidden text-slate-600 sm:inline">{auth.user.displayName}</span>
      ) : (
        <Link
          to="/account"
          className="hidden font-semibold text-indigo-600 hover:underline sm:inline"
          aria-label={`Account: ${auth.user.displayName}`}
        >
          {auth.user.displayName}
        </Link>
      )}
      <button
        type="button"
        onClick={() =>
          logout.mutate(undefined, { onSuccess: () => navigate('/', { replace: true }) })
        }
        className="rounded-lg px-3 py-1.5 font-semibold text-indigo-600 ring-1 ring-indigo-200 hover:bg-indigo-50"
      >
        Sign out
      </button>
    </div>
  );
}

/** T10.5: the teacher's flag inbox, with a badge counting new (open) flags. */
function FlagsLink() {
  const open = useFlags('open').data?.flags.length ?? 0;
  return (
    <Link
      to="/teacher/flags"
      className="flex items-center gap-1.5 font-semibold text-indigo-600 hover:underline"
      aria-label={open ? `Flags, ${open} new` : 'Flags'}
    >
      Flags
      {open ? (
        <span
          aria-hidden="true"
          className="min-w-5 rounded-full bg-rose-600 px-1.5 text-center text-xs leading-5 font-bold text-white"
        >
          {open > 99 ? '99+' : open}
        </span>
      ) : null}
    </Link>
  );
}

export function AppRoutes() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 print:bg-white">
      <header className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <h1 className="text-xl font-bold tracking-tight text-indigo-600">
            <Link to="/">MathScript</Link>
          </h1>
          <AccountMenu />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 print:max-w-none print:p-0">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/student/login" element={<StudentLoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/account-deleted" element={<AccountDeletedPage />} />
          <Route
            path="/account"
            element={
              <RequireRole role={['teacher', 'parent']}>
                <AccountPage />
              </RequireRole>
            }
          />
          <Route
            path="/parent/children/:studentId/delete"
            element={
              <RequireRole role="parent">
                <DeleteChildPage />
              </RequireRole>
            }
          />
          <Route
            path="/student"
            element={
              <RequireRole role="student">
                <StudentHome />
              </RequireRole>
            }
          />
          <Route
            path="/student/worksheets/:worksheetId"
            element={
              <RequireRole role="student">
                <WorksheetPlayerPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher"
            element={
              <RequireRole role="teacher">
                <TeacherHome />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/classes/:classId/dashboard"
            element={
              <RequireRole role="teacher">
                <ClassDashboardPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/classes/:classId/progress"
            element={
              <RequireRole role="teacher">
                <ClassProgressPage />
              </RequireRole>
            }
          />
          <Route
            path="/students/:studentId/report"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <StudentReportPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/flags"
            element={
              <RequireRole role="teacher">
                <FlagInboxPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/classes/:classId"
            element={
              <RequireRole role="teacher">
                <ClassPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/classes/:classId/worksheets/new"
            element={
              <RequireRole role="teacher">
                <CreateWorksheetPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/worksheets/:worksheetId"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <WorksheetReviewPage />
              </RequireRole>
            }
          />
          <Route
            path="/teacher/classes/:classId/cards"
            element={
              <RequireRole role="teacher">
                <LoginCards />
              </RequireRole>
            }
          />
          <Route
            path="/parent"
            element={
              <RequireRole role="parent">
                <ParentHome />
              </RequireRole>
            }
          />
          <Route
            path="/print/worksheets/:worksheetId"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <PrintWorksheetPage />
              </RequireRole>
            }
          />
          <Route
            path="/print/worksheets/:worksheetId/key"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <PrintWorksheetPage withKey />
              </RequireRole>
            }
          />
          <Route
            path="/print/batch/:batchId"
            element={
              <RequireRole role={['teacher', 'admin']}>
                <PrintBatchPage />
              </RequireRole>
            }
          />
          <Route
            path="/print/batch/:batchId/key"
            element={
              <RequireRole role={['teacher', 'admin']}>
                <PrintBatchPage withKey />
              </RequireRole>
            }
          />
          <Route
            path="/results"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <ResultsLookupPage />
              </RequireRole>
            }
          />
          <Route
            path="/results/:worksheetId"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <EnterResultsPage />
              </RequireRole>
            }
          />
          <Route
            path="/parent/children/:studentId"
            element={
              <RequireRole role="parent">
                <ChildPracticePage />
              </RequireRole>
            }
          />
          <Route
            path="/parent/children/:studentId/worksheets/new"
            element={
              <RequireRole role="parent">
                <NewChildWorksheetPage />
              </RequireRole>
            }
          />
          <Route
            path="/parent/add-child"
            element={
              <RequireRole role="parent">
                <AddChildPage />
              </RequireRole>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireRole role="admin">
                <AdminHome />
              </RequireRole>
            }
          />
          <Route
            path="/skills"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <SkillCatalogPage />
              </RequireRole>
            }
          />
          <Route
            path="/skills/:skillId/lesson"
            element={
              <RequireRole role={['teacher', 'parent', 'admin']}>
                <LessonPage />
              </RequireRole>
            }
          />
          {GeneratorPlayground ? (
            <Route
              path="/dev/generators"
              element={
                <Suspense fallback={<Loading />}>
                  <GeneratorPlayground />
                </Suspense>
              }
            />
          ) : null}
          {AnswerInputsDemo ? (
            <Route
              path="/dev/inputs"
              element={
                <Suspense fallback={<Loading />}>
                  <AnswerInputsDemo />
                </Suspense>
              }
            />
          ) : null}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
