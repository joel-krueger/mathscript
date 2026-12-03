import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, YAMLParseError } from 'yaml';
import { z } from 'zod';
import { visualSchema, type Visual } from '@mathscript/generators';
import { CatalogError, type Catalog } from './catalog.js';

// Lessons (T10.1): one Markdown file per skill in packages/curriculum/lessons/<skill-slug>.md.
// The body is a small, kid-friendly subset of Markdown (see docs/lessons.md):
//
//   # Heading            a heading
//   plain lines          a paragraph (consecutive lines join); **bold** and $math$ inline
//   - item               a bulleted list
//   ```visual … ```      a picture, as the same JSON the generators use (objects, ten-frame, …)
//   ::example 2          a worked example generated live from the skill's own generator at
//                        difficulty 2, so examples always look like the practice problems
//
// Example n (counting from 0) uses deriveSeed(exampleSeed, n), so it is the same every time.

/** packages/curriculum/lessons, or `$MATHSCRIPT_CURRICULUM_DIR/lessons` (see CATALOG_DIR). */
export const LESSONS_DIR = process.env.MATHSCRIPT_CURRICULUM_DIR
  ? join(process.env.MATHSCRIPT_CURRICULUM_DIR, 'lessons')
  : fileURLToPath(new URL('../lessons', import.meta.url));

export type LessonInline =
  { type: 'text'; value: string; bold?: boolean } | { type: 'math'; latex: string };

export type ParsedLessonBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; inline: LessonInline[] }
  | { type: 'list'; items: LessonInline[][] }
  | { type: 'visual'; visual: Visual }
  | { type: 'example'; difficulty: 1 | 2 | 3 };

export interface CatalogLesson {
  /** Skill slug, matching the file name. */
  skill: string;
  title: string;
  version: number;
  exampleSeed: number;
  /** The body as written (stored in lessons.content_md and parsed again when served). */
  body: string;
  blocks: ParsedLessonBlock[];
  file: string;
}

const frontMatterSchema = z.strictObject({
  skill: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'skill must be a skill slug'),
  title: z.string().trim().min(1).max(80),
  version: z.number().int().min(1),
  exampleSeed: z.number().int().min(0).max(0xffffffff),
});

const MAX_BLOCKS = 40;

/** Splits "---\nyaml\n---\nbody" into its parts. */
function splitFrontMatter(text: string): { yaml: string; body: string } | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  return m ? { yaml: m[1]!, body: m[2]! } : null;
}

/** `**bold**` and `$math$` inside a line. */
export function parseInline(text: string): LessonInline[] {
  const out: LessonInline[] = [];
  const parts = text.split(/(\$[^$]+\$)/);
  for (const part of parts) {
    if (!part) continue;
    if (part.length > 2 && part.startsWith('$') && part.endsWith('$')) {
      out.push({ type: 'math', latex: part.slice(1, -1).trim() });
      continue;
    }
    const bits = part.split(/(\*\*[^*]+\*\*)/);
    for (const bit of bits) {
      if (!bit) continue;
      if (bit.length > 4 && bit.startsWith('**') && bit.endsWith('**')) {
        out.push({ type: 'text', value: bit.slice(2, -2), bold: true });
      } else {
        out.push({ type: 'text', value: bit });
      }
    }
  }
  return out;
}

/** Parses a lesson body. Problems are pushed to `issues` with the line number. */
export function parseLessonBody(
  body: string,
  issues: string[] = [],
  where = 'lesson',
): ParsedLessonBlock[] {
  const blocks: ParsedLessonBlock[] = [];
  const lines = body.split(/\r?\n/);
  let paragraph: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (paragraph.length)
      blocks.push({ type: 'paragraph', inline: parseInline(paragraph.join(' ')) });
    if (list.length) blocks.push({ type: 'list', items: list.map(parseInline) });
    paragraph = [];
    list = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const at = `${where}, line ${i + 1}`;
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith('```')) {
      flush();
      const kind = line.slice(3).trim();
      const start = i;
      const json: string[] = [];
      for (i++; i < lines.length && lines[i]!.trim() !== '```'; i++) json.push(lines[i]!);
      if (i >= lines.length) {
        issues.push(`${where}, line ${start + 1}: the \`\`\`${kind} block is never closed`);
        break;
      }
      if (kind !== 'visual') {
        issues.push(`${where}, line ${start + 1}: only \`\`\`visual blocks are supported`);
        continue;
      }
      try {
        const visual = visualSchema.safeParse(JSON.parse(json.join('\n')));
        if (visual.success) blocks.push({ type: 'visual', visual: visual.data });
        else
          issues.push(
            `${where}, line ${start + 1}: bad visual: ${visual.error.issues[0]?.message ?? ''}`,
          );
      } catch {
        issues.push(`${where}, line ${start + 1}: the visual block isn’t valid JSON`);
      }
      continue;
    }
    const example = /^::example(?:\s+(\S+))?$/.exec(line);
    if (example) {
      flush();
      const d = Number(example[1] ?? 1);
      if (d === 1 || d === 2 || d === 3) blocks.push({ type: 'example', difficulty: d });
      else issues.push(`${at}: ::example takes a difficulty of 1, 2 or 3`);
      continue;
    }
    if (line.startsWith('::')) {
      issues.push(`${at}: unknown directive "${line}"`);
      continue;
    }
    const heading = /^#{1,3}\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', text: heading[1]!.trim() });
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (item) {
      if (paragraph.length) {
        blocks.push({ type: 'paragraph', inline: parseInline(paragraph.join(' ')) });
        paragraph = [];
      }
      list.push(item[1]!);
      continue;
    }
    if (list.length) flush();
    paragraph.push(line);
  }
  flush();
  if (blocks.length === 0) issues.push(`${where}: the lesson is empty`);
  if (blocks.length > MAX_BLOCKS) issues.push(`${where}: at most ${MAX_BLOCKS} blocks`);
  return blocks;
}

export interface LessonFile {
  name: string;
  text: string;
}

/**
 * Parses lesson files and checks them against the catalog: the skill exists, the file is named
 * after it, and a lesson with worked examples belongs to a skill that has a generator.
 */
export function parseLessons(files: LessonFile[], catalog: Catalog): CatalogLesson[] {
  const issues: string[] = [];
  const skills = new Map(catalog.skills.map((s) => [s.slug, s]));
  const lessons: CatalogLesson[] = [];
  for (const file of files) {
    const where = `lessons/${file.name}`;
    const parts = splitFrontMatter(file.text);
    if (!parts) {
      issues.push(`${where}: starts with front matter between --- lines`);
      continue;
    }
    let meta: unknown;
    try {
      meta = parseYaml(parts.yaml);
    } catch (err) {
      issues.push(`${where}: ${err instanceof YAMLParseError ? err.message : String(err)}`);
      continue;
    }
    const fm = frontMatterSchema.safeParse(meta);
    if (!fm.success) {
      for (const issue of fm.error.issues)
        issues.push(`${where}: ${issue.path.join('.') || 'front matter'}: ${issue.message}`);
      continue;
    }
    if (file.name !== `${fm.data.skill}.md`)
      issues.push(`${where}: should be named ${fm.data.skill}.md`);
    const skill = skills.get(fm.data.skill);
    if (!skill) issues.push(`${where}: no skill "${fm.data.skill}" in the catalog`);
    const blocks = parseLessonBody(parts.body, issues, where);
    if (skill && !skill.generator && blocks.some((b) => b.type === 'example')) {
      issues.push(`${where}: worked examples need the skill to have a generator`);
    }
    lessons.push({ ...fm.data, body: parts.body.trim(), blocks, file: file.name });
  }
  if (issues.length) throw new CatalogError(issues);
  return lessons.sort((a, b) => a.skill.localeCompare(b.skill));
}

/** Reads every .md file in `dir` (Node only); a missing folder means no lessons. */
export function readLessonFiles(dir = LESSONS_DIR): LessonFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}
