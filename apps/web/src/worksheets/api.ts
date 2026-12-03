import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassAssignmentsResponse,
  CreateWorksheetInput,
  CreateWorksheetsResponse,
  StudentWorksheetsResponse,
  WorksheetReviewResponse,
} from '@mathscript/shared';
import { apiGet, apiPost } from '../lib/api';

// Phase 7 worksheet hooks. Mutations invalidate everything under ['worksheets'].

export const worksheetKeys = {
  all: ['worksheets'] as const,
  forClass: (classId: string) => ['worksheets', 'class', classId] as const,
  review: (id: string) => ['worksheets', 'review', id] as const,
  mine: () => ['worksheets', 'me'] as const,
};

export const useClassAssignments = (classId: string) =>
  useQuery({
    queryKey: worksheetKeys.forClass(classId),
    queryFn: ({ signal }) =>
      apiGet<ClassAssignmentsResponse>(`/classes/${classId}/worksheets`, { signal }),
  });

export const useWorksheetReview = (id: string) =>
  useQuery({
    queryKey: worksheetKeys.review(id),
    queryFn: ({ signal }) => apiGet<WorksheetReviewResponse>(`/worksheets/${id}`, { signal }),
  });

export const useMyWorksheets = () =>
  useQuery({
    queryKey: worksheetKeys.mine(),
    queryFn: ({ signal }) => apiGet<StudentWorksheetsResponse>('/me/worksheets', { signal }),
  });

function useWorksheetMutation<TInput, TOutput>(fn: (input: TInput) => Promise<TOutput>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: worksheetKeys.all }),
  });
}

export const useCreateWorksheets = () =>
  useWorksheetMutation((input: CreateWorksheetInput) =>
    apiPost<CreateWorksheetsResponse>('/worksheets', input),
  );

export const useCancelAssignment = (classId: string) =>
  useWorksheetMutation((batchId: string) =>
    apiPost<{ cancelled: number }>(`/classes/${classId}/assignments/${batchId}/cancel`),
  );

export const useCancelWorksheet = () =>
  useWorksheetMutation((worksheetId: string) =>
    apiPost<{ cancelled: number }>(`/worksheets/${worksheetId}/cancel`),
  );
