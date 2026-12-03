import { parse as parseYaml, YAMLParseError } from 'yaml';
import { z } from 'zod';
import type { CatalogLesson } from './lessons.js';

// The skill catalog: Common Core standards (standards.yaml) and skills (one grade-*.yaml file per
// grade). parseCatalog() turns the file contents into typed objects and checks them; any problem
// is reported, with every other problem found, in a single CatalogError. See docs/curriculum.md.

export const MIN_GRADE = 0;
export const MAX_GRADE = 8;

export interface CatalogStandard {
  code: string;
  grade: number;
  domain: string;
  domainCode: string;
  cluster: string;
  clusterCode: string;
  description: string;
}

export type CatalogSkillStatus = 'active' | 'pending';

export interface CatalogSkill {
  slug: string;
  /** Standard code, e.g. "K.CC.B.5". */
  standard: string;
  grade: number;
  name: string;
  sortOrder: number;
  /** Generator key (packages/generators), or null while the skill is pending. */
  generator: string | null;
  status: CatalogSkillStatus;
  /** Slugs of skills to master first. */
  prerequisites: string[];
  /** The file the skill came from, for messages. */
  file: string;
}

export interface Catalog {
  standards: CatalogStandard[];
  /** Skills in topological order: every skill comes after its prerequisites. */
  skills: CatalogSkill[];
  /** Lessons (T10.1), filled in by loadCatalog(); parseCatalog() alone leaves this empty. */
  lessons?: CatalogLesson[];
}

export interface CatalogFile {
  /** File name, e.g. "grade-k.yaml". */
  name: string;
  text: string;
}

export class CatalogError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(
      `The skill catalog has ${issues.length} problem(s):\n${issues.map((i) => `  - ${i}`).join('\n')}`,
    );
    this.name = 'CatalogError';
    this.issues = issues;
  }
}

export const STANDARDS_FILE = 'standards.yaml';
const GRADE_FILE = /^grade-(k|[1-8])\.yaml$/;

/** "grade-k.yaml" -> 0, "grade-3.yaml" -> 3; null for other names. */
export function gradeOfFile(name: string): number | null {
  const m = GRADE_FILE.exec(name);
  if (!m) return null;
  return m[1] === 'k' ? 0 : Number(m[1]);
}

/** Grade from a standard, cluster, or domain code: "K.CC.A.1" -> 0, "6.RP.A.1" -> 6. */
export function gradeOfCode(code: string): number | null {
  const prefix = code.split('.')[0];
  if (prefix === 'K') return 0;
  return prefix && /^[1-8]$/.test(prefix) ? Number(prefix) : null;
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DOMAIN_CODE = /^(K|[1-8])\.[A-Z]+$/;
const CLUSTER_CODE = /^(K|[1-8])\.[A-Z]+\.[A-Z]$/;
const STANDARD_CODE = /^(K|[1-8])\.[A-Z]+\.[A-Z]\.\d+[a-z]?$/;

const text = z.string().trim().min(1);

const standardsFileSchema = z.array(
  z.strictObject({
    domain: text,
    code: z.string().regex(DOMAIN_CODE, 'domain codes look like "K.CC" or "6.RP"'),
    clusters: z
      .array(
        z.strictObject({
          code: z.string().regex(CLUSTER_CODE, 'cluster codes look like "K.CC.A"'),
          name: text,
          standards: z
            .array(
              z.strictObject({
                code: z.string().regex(STANDARD_CODE, 'standard codes look like "K.CC.A.1"'),
                description: text,
              }),
            )
            .min(1),
        }),
      )
      .min(1),
  }),
);

const skillsFileSchema = z.array(
  z.strictObject({
    slug: z.string().regex(KEBAB, 'slugs are lowercase words joined by hyphens'),
    standard: z.string(),
    name: text.max(80),
    sortOrder: z.number().int().nonnegative(),
    generator: z
      .string()
      .regex(KEBAB, 'generator keys are lowercase words joined by hyphens')
      .optional(),
    status: z.enum(['active', 'pending']).optional(),
    prerequisites: z.array(z.string()).optional(),
  }),
);

function zodIssues(file: string, error: z.ZodError, describe: (path: PropertyKey[]) => string) {
  return error.issues.map((i) => `${file}: ${describe(i.path)}: ${i.message}`);
}

function parseYamlFile(file: CatalogFile, issues: string[]): unknown {
  try {
    return parseYaml(file.text) ?? [];
  } catch (err) {
    const msg = err instanceof YAMLParseError ? err.message.split('\n')[0] : String(err);
    issues.push(`${file.name}: invalid YAML: ${msg}`);
    return undefined;
  }
}

export interface ParseOptions {
  /**
   * Generator keys that exist (T5.7). When given, every active skill's generator must be one of
   * them. loadCatalog passes the registry's keys.
   */
  generatorKeys?: ReadonlySet<string>;
}

/** Parses and validates the catalog. Throws a CatalogError listing every problem found. */
export function parseCatalog(files: CatalogFile[], options: ParseOptions = {}): Catalog {
  const issues: string[] = [];
  const standards: CatalogStandard[] = [];
  const skills: CatalogSkill[] = [];

  const standardsFile = files.find((f) => f.name === STANDARDS_FILE);
  if (!standardsFile) issues.push(`${STANDARDS_FILE} is missing`);
  for (const f of files) {
    if (f.name !== STANDARDS_FILE && gradeOfFile(f.name) === null) {
      issues.push(
        `${f.name}: unexpected file; skill files are named grade-k.yaml, grade-1.yaml … grade-8.yaml`,
      );
    }
  }

  // Standards
  if (standardsFile) {
    const raw = parseYamlFile(standardsFile, issues);
    const parsed = raw === undefined ? undefined : standardsFileSchema.safeParse(raw);
    if (parsed && !parsed.success) {
      issues.push(...zodIssues(STANDARDS_FILE, parsed.error, (p) => `entry ${p.join('.')}`));
    }
    const seen = new Set<string>();
    for (const domain of parsed?.success ? parsed.data : []) {
      for (const cluster of domain.clusters) {
        if (!cluster.code.startsWith(`${domain.code}.`)) {
          issues.push(
            `${STANDARDS_FILE}: cluster ${cluster.code} is listed under domain ${domain.code}`,
          );
        }
        for (const s of cluster.standards) {
          if (!s.code.startsWith(`${cluster.code}.`)) {
            issues.push(
              `${STANDARDS_FILE}: standard ${s.code} is listed under cluster ${cluster.code}`,
            );
          }
          if (seen.has(s.code))
            issues.push(`${STANDARDS_FILE}: standard ${s.code} is listed twice`);
          seen.add(s.code);
          standards.push({
            code: s.code,
            grade: gradeOfCode(s.code) ?? 0,
            domain: domain.domain,
            domainCode: domain.code,
            cluster: cluster.name,
            clusterCode: cluster.code,
            description: s.description,
          });
        }
      }
    }
  }
  const standardByCode = new Map(standards.map((s) => [s.code, s]));

  // Skills
  const fileOfSlug = new Map<string, string>();
  for (const file of files) {
    const grade = gradeOfFile(file.name);
    if (grade === null) continue;
    const raw = parseYamlFile(file, issues);
    if (raw === undefined) continue;
    const parsed = skillsFileSchema.safeParse(raw);
    if (!parsed.success) {
      issues.push(
        ...zodIssues(file.name, parsed.error, (p) => {
          const entry = typeof p[0] === 'number' && Array.isArray(raw) ? raw[p[0]] : undefined;
          const slug = (entry as { slug?: unknown } | undefined)?.slug;
          const field = p.slice(1).join('.');
          return `${typeof slug === 'string' ? `skill "${slug}"` : `entry ${String(p[0])}`}${field ? ` ${field}` : ''}`;
        }),
      );
      continue;
    }
    const sortOrders = new Map<number, string>();
    for (const s of parsed.data) {
      const at = `${file.name}: skill "${s.slug}"`;
      const other = fileOfSlug.get(s.slug);
      if (other) issues.push(`${at}: slug is already used in ${other}`);
      fileOfSlug.set(s.slug, file.name);

      const standard = standardByCode.get(s.standard);
      if (!standard) issues.push(`${at}: standard ${s.standard} isn't in ${STANDARDS_FILE}`);
      else if (standard.grade !== grade) {
        issues.push(`${at}: standard ${s.standard} is for another grade than ${file.name}`);
      }

      const clash = sortOrders.get(s.sortOrder);
      if (clash) issues.push(`${at}: sortOrder ${s.sortOrder} is also used by "${clash}"`);
      sortOrders.set(s.sortOrder, s.slug);

      if (!s.generator && s.status !== 'pending') {
        issues.push(`${at}: name a generator, or mark it "status: pending"`);
      }
      if (
        s.generator &&
        s.status !== 'pending' &&
        options.generatorKeys &&
        !options.generatorKeys.has(s.generator)
      ) {
        issues.push(
          `${at}: generator "${s.generator}" doesn't exist in packages/generators (add it to ALL_GENERATORS, or mark the skill "status: pending")`,
        );
      }
      const prerequisites = s.prerequisites ?? [];
      if (new Set(prerequisites).size !== prerequisites.length) {
        issues.push(`${at}: a prerequisite is listed twice`);
      }
      if (prerequisites.includes(s.slug)) issues.push(`${at}: can't be its own prerequisite`);

      skills.push({
        slug: s.slug,
        standard: s.standard,
        grade,
        name: s.name,
        sortOrder: s.sortOrder,
        generator: s.generator ?? null,
        status: s.generator && s.status !== 'pending' ? 'active' : 'pending',
        prerequisites: [...new Set(prerequisites)].filter((p) => p !== s.slug),
        file: file.name,
      });
    }
  }

  const bySlug = new Map(skills.map((s) => [s.slug, s]));
  for (const s of skills) {
    for (const p of s.prerequisites) {
      const prereq = bySlug.get(p);
      if (!prereq) issues.push(`${s.file}: skill "${s.slug}": prerequisite "${p}" doesn't exist`);
      else if (prereq.grade > s.grade) {
        issues.push(`${s.file}: skill "${s.slug}": prerequisite "${p}" is from a later grade`);
      }
    }
  }

  let ordered = skills;
  if (issues.length === 0) {
    const result = topologicalSort(skills);
    if ('cycle' in result) issues.push(`prerequisites form a cycle: ${result.cycle.join(' → ')}`);
    else ordered = result.order;
  }

  if (issues.length) throw new CatalogError(issues);
  return { standards, skills: ordered };
}

/**
 * Orders skills so each comes after its prerequisites (stable: otherwise by grade, then
 * sortOrder). Returns one cycle, as a slug path ending where it started, if there is one.
 * Assumes every prerequisite exists.
 */
export function topologicalSort(
  skills: CatalogSkill[],
): { order: CatalogSkill[] } | { cycle: string[] } {
  const bySlug = new Map(skills.map((s) => [s.slug, s]));
  const sorted = [...skills].sort((a, b) => a.grade - b.grade || a.sortOrder - b.sortOrder);
  const state = new Map<string, 'visiting' | 'done'>();
  const order: CatalogSkill[] = [];
  const stack: string[] = [];

  function visit(slug: string): string[] | null {
    const s = state.get(slug);
    if (s === 'done') return null;
    if (s === 'visiting') return [...stack.slice(stack.indexOf(slug)), slug];
    state.set(slug, 'visiting');
    stack.push(slug);
    const skill = bySlug.get(slug);
    for (const p of skill?.prerequisites ?? []) {
      const cycle = visit(p);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(slug, 'done');
    if (skill) order.push(skill);
    return null;
  }

  for (const s of sorted) {
    const cycle = visit(s.slug);
    if (cycle) return { cycle };
  }
  return { order };
}
