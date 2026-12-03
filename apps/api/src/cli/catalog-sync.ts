import { CatalogError, loadCatalog } from '@mathscript/curriculum';
import { syncCatalog, totalChanges } from '../catalog/sync.js';
import { createPrismaClient } from '../db.js';
import { loadEnv } from '../env.js';

// `pnpm catalog:sync`: copies packages/curriculum/catalog into DATABASE_URL. Safe to run any time.

let catalog;
try {
  catalog = loadCatalog();
} catch (err) {
  console.error(err instanceof CatalogError ? err.message : err);
  process.exit(1);
}

const env = loadEnv();
const db = createPrismaClient(env.DATABASE_URL);
try {
  const r = await syncCatalog(db, catalog);
  console.log(
    totalChanges(r) === 0
      ? 'Catalog already up to date.'
      : [
          'Catalog synced:',
          `  standards: ${r.standards.created} created, ${r.standards.updated} updated`,
          `  skills: ${r.skills.created} created, ${r.skills.updated} updated, ${r.skills.deactivated} marked inactive`,
          `  prerequisites: ${r.prerequisites.added} added, ${r.prerequisites.removed} removed`,
        ].join('\n'),
  );
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
