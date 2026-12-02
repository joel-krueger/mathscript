import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AuthResponse,
  LoginInput,
  PublicAuth,
  RegisterInput,
  StudentLoginInput,
} from '@mathscript/shared';
import { apiGet, apiPost } from '../lib/api';

export const AUTH_QUERY_KEY = ['auth', 'me'] as const;

export const getMe = ({ signal }: { signal?: AbortSignal } = {}) =>
  apiGet<AuthResponse>('/auth/me', { signal });

/** Who is signed in, from GET /api/auth/me. `auth` is null when signed out. */
export function useAuth() {
  const query = useQuery({ queryKey: AUTH_QUERY_KEY, queryFn: getMe, staleTime: 60_000 });
  return {
    auth: query.data?.auth ?? null,
    isLoading: query.isPending,
    error: query.error,
    refetch: query.refetch,
  };
}

function useSignInMutation<TInput>(path: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TInput) => apiPost<AuthResponse>(path, input),
    onSuccess: (data) => {
      queryClient.setQueryData(AUTH_QUERY_KEY, data);
    },
  });
}

export const useLogin = () => useSignInMutation<LoginInput>('/auth/login');
export const useRegister = () => useSignInMutation<RegisterInput>('/auth/register');
export const useStudentLogin = () => useSignInMutation<StudentLoginInput>('/auth/student-login');

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost<void>('/auth/logout'),
    onSuccess: () => {
      // Drop everything cached for the previous user before anyone else uses this device.
      queryClient.clear();
      queryClient.setQueryData(AUTH_QUERY_KEY, { auth: null } satisfies AuthResponse);
    },
  });
}

export type Role = 'teacher' | 'parent' | 'admin' | 'student';

export function roleOf(auth: PublicAuth): Role {
  return auth.kind === 'student' ? 'student' : auth.user.role;
}

/** Each role's home page. */
export const HOME_PATH: Record<Role, string> = {
  teacher: '/teacher',
  parent: '/parent',
  admin: '/admin',
  student: '/student',
};

/** Where a signed-out visitor to a page for `role` is sent to sign in. */
export const loginPathFor = (role: Role) => (role === 'student' ? '/student/login' : '/login');

/**
 * Where to go after signing in: back to the page that sent them to log in, if it belongs to
 * their role, otherwise their home page.
 */
export function afterSignInPath(auth: PublicAuth, from: unknown): string {
  const home = HOME_PATH[roleOf(auth)];
  if (typeof from === 'string' && (from === home || from.startsWith(`${home}/`))) return from;
  return home;
}
