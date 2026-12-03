import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCatalog, type Catalog, type CatalogFile } from './catalog.js';

/** packages/curriculum/catalog */
export const CATALOG_DIR = fileURLToPath(new URL('../catalog', import.meta.url));

/** Reads every .yaml file in `dir` (Node only). */
export function readCatalogFiles(dir = CATALOG_DIR): CatalogFile[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}

/** Loads and validates the catalog from disk. Throws a CatalogError on any problem. */
export function loadCatalog(dir = CATALOG_DIR): Catalog {
  return parseCatalog(readCatalogFiles(dir));
}
