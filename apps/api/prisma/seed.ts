import { loadEnv } from '../src/env.js';
import { createPrismaClient } from '../src/db.js';
import { seedDevData } from '../src/dev/seed.js';

// Development seed (`pnpm db:seed`, and automatically after `pnpm db:reset`). Idempotent.
const env = loadEnv();
if (env.NODE_ENV === 'production') {
  console.error(
    'Refusing to seed: NODE_ENV is production. The seed creates logins with known passwords.',
  );
  process.exit(1);
}

const db = createPrismaClient(env.DATABASE_URL);
try {
  await seedDevData(db);
  console.log('Seed complete. Dev logins are listed in the README.');
} finally {
  await db.$disconnect();
}
