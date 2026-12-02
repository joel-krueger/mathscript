import { parseArgs } from 'node:util';
import { createAdmin } from '../auth/admin.js';
import { createPrismaClient } from '../db.js';
import { loadEnv } from '../env.js';

// Usage: pnpm --filter @mathscript/api admin:create --email ops@example.com --name "Ops Person"
// Prints a generated password once. Store it in a password manager; it cannot be shown again.

const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' } },
});
if (!values.email || !values.name) {
  console.error('Usage: admin:create --email <email> --name "<display name>"');
  process.exit(1);
}

const env = loadEnv();
const db = createPrismaClient(env.DATABASE_URL);
try {
  const admin = await createAdmin(db, { email: values.email, displayName: values.name });
  console.log(`Created admin ${admin.email} (${admin.id})`);
  console.log(`Password (shown once): ${admin.password}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
