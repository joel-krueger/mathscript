import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type {
  ClassDashboardResponse,
  ClassOverviewResponse,
  StudentActivityResponse,
  StudentProgressResponse,
} from '@mathscript/shared';
import { apiGet } from '../lib/api';

// Phase 11 report hooks. Reports are read-only; a minute of staleness is fine.

const STALE = 60_000;

export const useStudentProgress = (studentId: string, grade?: number) =>
  useQuery({
    queryKey: ['reports', 'progress', studentId, grade ?? 'default'],
    queryFn: ({ signal }) =>
      apiGet<StudentProgressResponse>(
        `/students/${studentId}/progress${grade === undefined ? '' : `?grade=${grade}`}`,
        { signal },
      ),
    staleTime: STALE,
  });

export const useStudentActivity = (studentId: string, weeks = 12) =>
  useInfiniteQuery({
    queryKey: ['reports', 'activity', studentId, weeks],
    queryFn: ({ signal, pageParam }) =>
      apiGet<StudentActivityResponse>(
        `/students/${studentId}/activity?weeks=${weeks}${pageParam ? `&cursor=${pageParam}` : ''}`,
        { signal },
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: STALE,
  });

export const useClassOverview = (classId: string, grade?: number, domain?: string) => {
  const params = new URLSearchParams();
  if (grade !== undefined) params.set('grade', String(grade));
  if (domain) params.set('domain', domain);
  const qs = params.toString();
  return useQuery({
    queryKey: ['reports', 'overview', classId, grade ?? 'default', domain ?? ''],
    queryFn: ({ signal }) =>
      apiGet<ClassOverviewResponse>(`/classes/${classId}/overview${qs ? `?${qs}` : ''}`, {
        signal,
      }),
    staleTime: STALE,
    placeholderData: (prev) => prev,
  });
};

export const useClassDashboard = (classId: string) =>
  useQuery({
    queryKey: ['reports', 'dashboard', classId],
    queryFn: ({ signal }) =>
      apiGet<ClassDashboardResponse>(`/classes/${classId}/dashboard`, { signal }),
    staleTime: STALE,
  });
