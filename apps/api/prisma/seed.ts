import { loadEnv } from '../src/env.js';
import { createPrismaClient } from '../src/db.js';
import { loadCatalog } from '@mathscript/curriculum';
import { syncCatalog } from '../src/catalog/sync.js';
import { seedDevData } from '../src/dev/seed.js';

// Development seed (`pnpm db:seed`, and automatically after `pnpm db:reset`): syncs the skill
// catalog, then creates the dev logins. Idempotent.
const env = loadEnv();
if (env.NODE_ENV === 'production') {
  console.error(
    'Refusing to seed: NODE_ENV is production. The seed creates logins with known passwords.',
  );
  process.exit(1);
}

const db = createPrismaClient(env.DATABASE_URL);
try {
  await syncCatalog(db, loadCatalog());
  await seedDevData(db);
  console.log('Seed complete. Dev logins are listed in the README.');
} finally {
  await db.$disconnect();
}
