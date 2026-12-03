import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddStudentInput,
  BulkAddResponse,
  ClassResponse,
  ClassesResponse,
  CreateClassInput,
  IssuedCode,
  NewYearInput,
  ParentChildrenResponse,
  RedeemInviteResponse,
  RosterResponse,
  StudentResponse,
  UpdateClassInput,
  UpdateStudentInput,
} from '@mathscript/shared';
import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api';

// TanStack Query hooks for Phase 3. Every class/roster mutation invalidates everything under
// ['classes'], which is cheap at classroom scale and keeps counts and rosters in sync.

export const classKeys = {
  all: ['classes'] as const,
  list: () => ['classes', 'list'] as const,
  detail: (id: string) => ['classes', id] as const,
  roster: (id: string) => ['classes', id, 'students'] as const,
};
export const childrenKey = ['parent', 'children'] as const;

export const useClasses = () =>
  useQuery({
    queryKey: classKeys.list(),
    queryFn: ({ signal }) => apiGet<ClassesResponse>('/classes', { signal }),
  });

export const useClass = (classId: string) =>
  useQuery({
    queryKey: classKeys.detail(classId),
    queryFn: ({ signal }) => apiGet<ClassResponse>(`/classes/${classId}`, { signal }),
  });

export const useRoster = (classId: string) =>
  useQuery({
    queryKey: classKeys.roster(classId),
    queryFn: ({ signal }) => apiGet<RosterResponse>(`/classes/${classId}/students`, { signal }),
  });

function useClassMutation<TInput, TOutput>(fn: (input: TInput) => Promise<TOutput>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: classKeys.all }),
  });
}

export const useCreateClass = () =>
  useClassMutation((input: CreateClassInput) => apiPost<ClassResponse>('/classes', input));

export const useUpdateClass = (classId: string) =>
  useClassMutation((input: UpdateClassInput) =>
    apiPatch<ClassResponse>(`/classes/${classId}`, input),
  );

export const useArchiveClass = (classId: string) =>
  useClassMutation(() => apiPost<ClassResponse>(`/classes/${classId}/archive`));

export const useRegenerateClassCode = (classId: string) =>
  useClassMutation(() => apiPost<ClassResponse>(`/classes/${classId}/regenerate-code`));

export const useNewYear = (classId: string) =>
  useClassMutation((input: NewYearInput) =>
    apiPost<ClassResponse>(`/classes/${classId}/new-year`, input),
  );

export const useAddStudent = (classId: string) =>
  useClassMutation((input: AddStudentInput) =>
    apiPost<StudentResponse>(`/classes/${classId}/students`, input),
  );

export const useBulkAddStudents = (classId: string) =>
  useClassMutation((names: string) =>
    apiPost<BulkAddResponse>(`/classes/${classId}/students/bulk`, { names }),
  );

const studentPath = (classId: string, studentId: string) =>
  `/classes/${classId}/students/${studentId}`;

export const useUpdateStudent = (classId: string, studentId: string) =>
  useClassMutation((input: UpdateStudentInput) =>
    apiPatch<StudentResponse>(studentPath(classId, studentId), input),
  );

export const useRemoveStudent = (classId: string, studentId: string) =>
  useClassMutation(() => apiDelete<void>(studentPath(classId, studentId)));

export const useRegenerateStudentCode = (classId: string, studentId: string) =>
  useClassMutation(() =>
    apiPost<StudentResponse>(`${studentPath(classId, studentId)}/regenerate-code`),
  );

export const useMoveStudent = (classId: string, studentId: string) =>
  useClassMutation((toClassId: string) =>
    apiPost<StudentResponse>(`${studentPath(classId, studentId)}/move`, { toClassId }),
  );

/** Codes don't change cached data, so these are plain mutations. */
export const useCreateParentInvite = (classId: string, studentId: string) =>
  useMutation({
    mutationFn: () => apiPost<IssuedCode>(`${studentPath(classId, studentId)}/parent-invites`),
  });

export const useCreateTransferCode = (classId: string, studentId: string) =>
  useMutation({
    mutationFn: () => apiPost<IssuedCode>(`${studentPath(classId, studentId)}/transfer-codes`),
  });

export const useRedeemTransfer = (classId: string) =>
  useClassMutation((code: string) =>
    apiPost<StudentResponse>(`/classes/${classId}/transfers/redeem`, { code }),
  );

// Parents

export const useChildren = () =>
  useQuery({
    queryKey: childrenKey,
    queryFn: ({ signal }) => apiGet<ParentChildrenResponse>('/parent/children', { signal }),
  });

export function useRedeemInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => apiPost<RedeemInviteResponse>('/parent/invites/redeem', { code }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: childrenKey }),
  });
}

/** "Dec 16, 2026" */
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "ABCD-EFGH": easier to read aloud and copy. Inputs accept it with or without the dash. */
export const formatCode = (code: string) =>
  code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
