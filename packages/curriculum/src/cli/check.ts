import { CatalogError } from '../catalog.js';
import { loadCatalog } from '../load.js';

// `pnpm catalog:check`: validates the catalog files (also run in CI).
try {
  const { standards, skills, lessons = [] } = loadCatalog();
  const active = skills.filter((s) => s.status === 'active').length;
  console.log(
    `Catalog OK: ${standards.length} standards, ${skills.length} skills (${active} active, ${skills.length - active} pending), ${lessons.length} lesson(s).`,
  );
} catch (err) {
  if (err instanceof CatalogError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
