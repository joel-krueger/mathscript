import { useQuery } from '@tanstack/react-query';
import type { SkillTreeResponse } from '@mathscript/shared';
import { apiGet } from '../lib/api';

/** The catalog changes only on deploy, so it can stay cached for a long time. */
export const useSkillTree = (grade: number) =>
  useQuery({
    queryKey: ['skills', 'tree', grade],
    queryFn: ({ signal }) => apiGet<SkillTreeResponse>(`/skills?grade=${grade}`, { signal }),
    staleTime: 60 * 60 * 1000,
  });
