import { z } from 'zod';

// Skill catalog API types (Phase 4).

/** `inactive` skills (removed from the catalog) only appear in skill details, never in the tree. */
export type SkillStatus = 'active' | 'pending' | 'inactive';

export const skillTreeQuerySchema = z.object({
  grade: z.coerce
    .number({ error: 'Choose a grade' })
    .int('Choose a grade')
    .min(0, 'Choose a grade')
    .max(8, 'Choose a grade'),
});
export type SkillTreeQuery = z.input<typeof skillTreeQuerySchema>;

export interface SkillNode {
  id: string;
  slug: string;
  name: string;
  status: Exclude<SkillStatus, 'inactive'>;
  /** T10.2: the skill has an active lesson (GET /api/skills/:id/lesson). */
  hasLesson: boolean;
}

export interface StandardNode {
  code: string;
  description: string;
  skills: SkillNode[];
}

export interface ClusterNode {
  name: string;
  standards: StandardNode[];
}

export interface DomainNode {
  name: string;
  clusters: ClusterNode[];
}

/**
 * GET /api/skills?grade=N: Domain -> Cluster -> Standard -> Skill. Skills are in catalog order
 * (sortOrder); each domain, cluster, and standard is placed by its first skill. Standards with no
 * skills are left out.
 */
export interface SkillTreeResponse {
  grade: number;
  domains: DomainNode[];
}

export interface SkillRef {
  id: string;
  slug: string;
  name: string;
  grade: number;
  status: SkillStatus;
}

/** GET /api/skills/:id */
export interface SkillDetailResponse {
  skill: SkillRef & {
    standard: { code: string; description: string; domain: string; cluster: string };
    /** Skills to master first, in catalog order. */
    prerequisites: SkillRef[];
  };
}
