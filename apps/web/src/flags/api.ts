import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateWorksheetsResponse,
  FlagResponse,
  FlagsResponse,
  ResolveFlagInput,
  TeacherFlag,
} from '@mathscript/shared';
import { apiGet, apiPost } from '../lib/api';
import { worksheetKeys } from '../worksheets/api';

// T10.5: teacher flag hooks. Every flag mutation invalidates everything under ['flags'], so the
// inbox and the nav badge agree.

export type FlagFilter = 'open' | 'unresolved' | 'resolved';

export const flagKeys = {
  all: ['flags'] as const,
  list: (status: FlagFilter) => ['flags', status] as const,
};

export const useFlags = (status: FlagFilter, opts: { enabled?: boolean } = {}) =>
  useQuery({
    queryKey: flagKeys.list(status),
    queryFn: ({ signal }) => apiGet<FlagsResponse>(`/flags?status=${status}`, { signal }),
    enabled: opts.enabled ?? true,
    staleTime: 30_000,
  });

function useFlagMutation<TInput, TOutput>(fn: (input: TInput) => Promise<TOutput>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flagKeys.all }),
  });
}

export const useAcknowledgeFlag = () =>
  useFlagMutation((id: string) => apiPost<FlagResponse>(`/flags/${id}/acknowledge`));

export const useResolveFlag = () =>
  useFlagMutation(({ id, ...body }: { id: string } & ResolveFlagInput) =>
    apiPost<FlagResponse>(`/flags/${id}/resolve`, body),
  );

export const EASIER_PRACTICE_COUNT = 10;

/**
 * "Assign easier practice": an interactive worksheet of the flagged skill at difficulty 1 for
 * that student, then the flag is acknowledged (it stays in the inbox until resolved).
 */
export function useAssignEasierPractice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (flag: TeacherFlag) => {
      const created = await apiPost<CreateWorksheetsResponse>('/worksheets', {
        classId: flag.class.id,
        studentIds: [flag.student.id],
        mode: 'interactive',
        source: 'skill',
        skillIds: [flag.skill.id],
        count: EASIER_PRACTICE_COUNT,
        difficulty: 1,
      });
      if (flag.status === 'open') await apiPost<FlagResponse>(`/flags/${flag.id}/acknowledge`);
      return created;
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: flagKeys.all }),
        queryClient.invalidateQueries({ queryKey: worksheetKeys.all }),
      ]),
  });
}
