// T12.4 load test data: CLASSES classes × STUDENTS students, each student with one assigned
// interactive worksheet of ITEMS problems. Writes load/.data/students.json (repo root): a signed session cookie
// and worksheet id per student, for answer-submit.js.
//
//   DATABASE_URL=... LOAD_SESSION_SECRET=... pnpm --filter @mathscript/api load:seed
//
// LOAD_SESSION_SECRET must be the SESSION_SECRET of the API under test. Run against an empty,
// migrated, catalog-synced database (never production): it signs in as everyone.
import { mkdirSync, writeFileSync } from 'node:fs';
import { sign } from '@fastify/cookie';
import { answerSpecSchema, formatAnswer } from '@mathscript/generators';
import { buildApp } from '../src/app.js';
import { SESSION_COOKIE, createSession } from '../src/auth/sessions.js';
import { createPrismaClient } from '../src/db.js';

const CLASSES = Number(process.env.CLASSES ?? 100);
const STUDENTS = Number(process.env.STUDENTS ?? 30);
const ITEMS = Number(process.env.ITEMS ?? 20);
const ORIGIN = 'http://localhost:5173';
const secret = process.env.LOAD_SESSION_SECRET;
const databaseUrl = process.env.DATABASE_URL;
if (!secret || !databaseUrl) throw new Error('Set DATABASE_URL and LOAD_SESSION_SECRET');

const db = createPrismaClient(databaseUrl);
const app = await buildApp({
  db,
  logger: false,
  rateLimits: false,
  auth: { sessionSecret: secret, allowedOrigins: [ORIGIN] },
});
const cookieFor = async (owner: Parameters<typeof createSession>[1]) =>
  `${SESSION_COOKIE}=${sign((await createSession(db, owner)).token, secret)}`;

async function call<T>(cookie: string, method: 'POST', url: string, payload: unknown): Promise<T> {
  const res = await app.inject({
    method,
    url,
    payload: payload as object,
    headers: { cookie, origin: ORIGIN },
  });
  if (res.statusCode >= 300) throw new Error(`${method} ${url}: ${res.statusCode} ${res.body}`);
  return res.json<T>();
}

const skills = await db.skill.findMany({ where: { status: 'active' }, select: { id: true } });
if (!skills.length) throw new Error('No active skills: run catalog sync first');
const names = Array.from({ length: STUDENTS }, (_, i) => `Student${i + 1} L`).join('\n');

/** Per student: a session cookie, the worksheet, and each item's right answer (k6 mixes in wrong ones). */
const out: { cookie: string; worksheetId: string; answers: Record<string, string> }[] = [];
const started = Date.now();
for (let c = 0; c < CLASSES; c++) {
  const teacher = await db.user.create({
    data: {
      email: `load-teacher-${c}-${started}@example.test`,
      passwordHash: 'x',
      role: 'teacher',
      displayName: `Teacher ${c}`,
    },
  });
  const cookie = await cookieFor({ userId: teacher.id });
  const { class: cls } = await call<{ class: { id: string } }>(cookie, 'POST', '/api/classes', {
    name: `Load ${c}`,
    gradeLevel: 0,
    timezone: 'America/Chicago',
  });
  const { students } = await call<{ students: { id: string }[] }>(
    cookie,
    'POST',
    `/api/classes/${cls.id}/students/bulk`,
    { names },
  );
  const { worksheets } = await call<{ worksheets: { id: string; studentId: string }[] }>(
    cookie,
    'POST',
    '/api/worksheets',
    {
      classId: cls.id,
      studentIds: students.map((s) => s.id),
      mode: 'interactive',
      source: 'skill',
      skillIds: skills.map((s) => s.id),
      count: ITEMS,
    },
  );
  const items = await db.worksheetItem.findMany({
    where: { worksheetId: { in: worksheets.map((w) => w.id) } },
    select: { id: true, worksheetId: true, problemJson: true },
  });
  for (const ws of worksheets) {
    const answers: Record<string, string> = {};
    for (const item of items.filter((i) => i.worksheetId === ws.id)) {
      const { answer } = item.problemJson as { answer: unknown };
      answers[item.id] = formatAnswer(answerSpecSchema.parse(answer));
    }
    out.push({
      cookie: await cookieFor({ studentId: ws.studentId, classId: cls.id }),
      worksheetId: ws.id,
      answers,
    });
  }
  if ((c + 1) % 10 === 0) console.log(`${c + 1}/${CLASSES} classes`);
}
mkdirSync(new URL('../../../load/.data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../../load/.data/students.json', import.meta.url), JSON.stringify(out));
console.log(`Seeded ${out.length} students in ${((Date.now() - started) / 1000).toFixed(1)}s`);
await app.close();
await db.$disconnect();
