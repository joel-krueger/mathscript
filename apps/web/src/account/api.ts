import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminDeletionRequestInput,
  AdminUserLookupResponse,
  AuthResponse,
  DeletionCodeResponse,
  PasswordResetConfirmInput,
} from '@mathscript/shared';
import { AUTH_QUERY_KEY } from '../auth/auth';
import { apiGet, apiPost } from '../lib/api';

export const usePasswordResetRequest = () =>
  useMutation({ mutationFn: (email: string) => apiPost<void>('/auth/password-reset', { email }) });

export const usePasswordResetConfirm = () =>
  useMutation({
    mutationFn: (input: PasswordResetConfirmInput) =>
      apiPost<void>('/auth/password-reset/confirm', input),
  });

/** The two steps of a deletion: email a code, then confirm with it. */
export interface DeletionEndpoints {
  requestCode: () => Promise<DeletionCodeResponse>;
  confirm: (code: string, request: DeletionCodeResponse) => Promise<void>;
}

export const childDeletion = (studentId: string): DeletionEndpoints => ({
  requestCode: () => apiPost<DeletionCodeResponse>(`/students/${studentId}/deletion-code`),
  confirm: (code) => apiPost<void>(`/students/${studentId}/delete`, { code }),
});

export const accountDeletion: DeletionEndpoints = {
  requestCode: () => apiPost<DeletionCodeResponse>('/me/deletion-code'),
  confirm: (code) => apiPost<void>('/me/delete', { code }),
};

export const adminDeletion = (input: AdminDeletionRequestInput): DeletionEndpoints => ({
  requestCode: () => apiPost<DeletionCodeResponse>('/admin/deletions', input),
  confirm: (code, request) =>
    apiPost<void>(`/admin/deletions/${request.requestId}/confirm`, { code }),
});

export function useAdminUserLookup(email: string | null) {
  return useQuery({
    queryKey: ['admin', 'user', email],
    queryFn: ({ signal }) =>
      apiGet<AdminUserLookupResponse>(`/admin/users?email=${encodeURIComponent(email!)}`, {
        signal,
      }),
    enabled: !!email,
  });
}

/** After deleting your own account: forget everything cached and show signed-out. */
export function useSignedOutAfterDeletion() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.clear();
    queryClient.setQueryData(AUTH_QUERY_KEY, { auth: null } satisfies AuthResponse);
  };
}
