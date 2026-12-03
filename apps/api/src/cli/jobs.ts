import { createPrismaClient } from '../db.js';
import { loadDatabaseUrl } from '../env.js';
import { runCleanup } from '../jobs/cleanup.js';

// T12.9: `pnpm jobs:cleanup` runs the cleanup once. With `--every <minutes>` it keeps running and
// repeats on that interval (the `jobs` service in docker-compose.prod.yml), so no cron is needed. A
// host scheduler can run the one-shot form instead.

const args = process.argv.slice(2);
const everyIndex = args.indexOf('--every');
const everyMinutes = everyIndex >= 0 ? Number(args[everyIndex + 1]) : 0;
if (everyIndex >= 0 && !(everyMinutes >= 1)) {
  console.error('Usage: jobs [--every <minutes>]');
  process.exit(2);
}

const databaseUrl = loadDatabaseUrl();
const db = createPrismaClient(databaseUrl);

async function once(): Promise<boolean> {
  const started = new Date();
  try {
    const report = await runCleanup(db, started);
    console.log(JSON.stringify({ job: 'cleanup', at: started.toISOString(), deleted: report }));
    return true;
  } catch (err) {
    console.error(
      JSON.stringify({ job: 'cleanup', at: started.toISOString(), error: String(err) }),
    );
    return false;
  }
}

if (!everyMinutes) {
  const ok = await once();
  await db.$disconnect();
  process.exit(ok ? 0 : 1);
}

let timer: NodeJS.Timeout | undefined;
const stop = () => {
  if (timer) clearTimeout(timer);
  void db.$disconnect().then(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
const loop = async () => {
  await once();
  timer = setTimeout(() => void loop(), everyMinutes * 60_000);
};
await loop();
