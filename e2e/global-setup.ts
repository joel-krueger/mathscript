import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Brings the e2e database up to date (pending migrations, then the skill catalog). Nothing is
 * deleted: each test signs up its own adults with unique emails, so runs don't collide and the
 * database can be reused. Create it once with `createdb mathscript_e2e`.
 */
export default function globalSetup(): void {
  const databaseUrl =
    process.env.E2E_DATABASE_URL ??
    'postgresql://mathscript:mathscript@localhost:5432/mathscript_e2e';
  if (!/_e2e\b|e2e/.test(new URL(databaseUrl).pathname)) {
    throw new Error(
      `E2E_DATABASE_URL must name an e2e database (got ${new URL(databaseUrl).pathname})`,
    );
  }
  const repo = fileURLToPath(new URL('..', import.meta.url));
  const env = { ...process.env, DATABASE_URL: databaseUrl };
  const run = (args: string[]) =>
    execFileSync('pnpm', ['--filter', '@mathscript/api', ...args], {
      cwd: repo,
      env,
      stdio: 'inherit',
    });
  run(['exec', 'prisma', 'migrate', 'deploy']);
  run(['catalog:sync']);
}
