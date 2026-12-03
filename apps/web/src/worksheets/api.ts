import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PracticeResponse,
  StudentWorksheetResponse,
  SubmitAnswerResponse,
  WorksheetCompletionSummary,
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
  student: (id: string) => ['worksheets', 'me', id] as const,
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

// Student player (Phase 8).

export const useStudentWorksheet = (id: string) =>
  useQuery({
    queryKey: worksheetKeys.student(id),
    queryFn: ({ signal }) => apiGet<StudentWorksheetResponse>(`/me/worksheets/${id}`, { signal }),
    // Answers are applied to the cache as they're recorded; refetching mid-worksheet would only
    // repeat what we already have.
    staleTime: Infinity,
  });

export function useSubmitAnswer(worksheetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      itemId,
      response,
      timeMs,
    }: {
      itemId: string;
      response: string;
      timeMs: number;
    }) =>
      apiPost<SubmitAnswerResponse>(`/me/worksheets/${worksheetId}/items/${itemId}/answer`, {
        response,
        timeMs,
      }),
    onSuccess: (res, { itemId, response }) => {
      if (res.result !== 'recorded') return;
      queryClient.setQueryData<StudentWorksheetResponse>(
        worksheetKeys.student(worksheetId),
        (old) => {
          if (!old) return old;
          const ws = old.worksheet;
          return {
            worksheet: {
              ...ws,
              status: 'in_progress',
              answered: ws.answered + 1,
              correct: ws.correct + (res.isCorrect ? 1 : 0),
              items: ws.items.map((it) =>
                it.id === itemId ? { ...it, result: { response, isCorrect: res.isCorrect } } : it,
              ),
            },
          };
        },
      );
    },
  });
}

export function useCompleteWorksheet(worksheetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost<WorksheetCompletionSummary>(`/me/worksheets/${worksheetId}/complete`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: worksheetKeys.mine(), exact: true }),
  });
}

export function usePractice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost<PracticeResponse>('/me/practice'),
    onSuccess: (res) =>
      queryClient.setQueryData<StudentWorksheetResponse>(worksheetKeys.student(res.worksheet.id), {
        worksheet: res.worksheet,
      }),
  });
}
