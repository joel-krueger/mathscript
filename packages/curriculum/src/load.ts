import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listGenerators } from '@mathscript/generators';
import { parseCatalog, type Catalog, type CatalogFile } from './catalog.js';
import { LESSONS_DIR, parseLessons, readLessonFiles } from './lessons.js';

/**
 * packages/curriculum/catalog, or `$MATHSCRIPT_CURRICULUM_DIR/catalog` when set (the production image
 * bundles the code, so paths relative to this file don't exist there).
 */
export const CATALOG_DIR = process.env.MATHSCRIPT_CURRICULUM_DIR
  ? join(process.env.MATHSCRIPT_CURRICULUM_DIR, 'catalog')
  : fileURLToPath(new URL('../catalog', import.meta.url));

/** Reads every .yaml file in `dir` (Node only). */
export function readCatalogFiles(dir = CATALOG_DIR): CatalogFile[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}

/** The keys of every registered generator. */
export const registeredGeneratorKeys = () => new Set(listGenerators().map((g) => g.key));

/**
 * Loads and validates the catalog from disk, including that each active skill's generator exists.
 * Throws a CatalogError on any problem.
 */
export function loadCatalog(dir = CATALOG_DIR, lessonsDir = LESSONS_DIR): Catalog {
  const catalog = parseCatalog(readCatalogFiles(dir), { generatorKeys: registeredGeneratorKeys() });
  return { ...catalog, lessons: parseLessons(readLessonFiles(lessonsDir), catalog) };
}
