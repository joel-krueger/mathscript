import { useQuery } from '@tanstack/react-query';
import type { LessonResponse } from '@mathscript/shared';
import { apiGet, isApiError } from '../lib/api';

/**
 * T10.2: a skill's lesson. Lessons change only on deploy, so they stay cached. A skill without a
 * lesson answers 404; that isn't retried and simply means "no Help button".
 */
export const useLesson = (skillId: string | undefined) =>
  useQuery({
    queryKey: ['skills', 'lesson', skillId],
    queryFn: ({ signal }) => apiGet<LessonResponse>(`/skills/${skillId}/lesson`, { signal }),
    enabled: Boolean(skillId),
    staleTime: 60 * 60 * 1000,
    retry: (count, err) => !(isApiError(err) && err.status === 404) && count < 2,
  });

export const isNoLesson = (err: unknown) => isApiError(err) && err.status === 404;
