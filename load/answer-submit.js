// T12.4: k6 load test. Every seeded student (100 classes × 30 by default) opens their worksheet and
// answers its problems one by one, 5 to 15 seconds apart (THINK_MIN/THINK_MAX), all at the same time,
// like every class in a school starting practice together. Seed first; see load/README.md.
//
//   k6 run -e BASE_URL=http://localhost:3000 load/answer-submit.js
//
// Pass: p95 of answer submits under 150 ms, and under 1% failed requests.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const ORIGIN = __ENV.ORIGIN || 'http://localhost:5173';
const THINK_MIN = Number(__ENV.THINK_MIN || 5);
const THINK_MAX = Number(__ENV.THINK_MAX || 15);
const students = new SharedArray('students', () => JSON.parse(open('./.data/students.json')));

export const options = {
  scenarios: {
    classrooms: {
      executor: 'per-vu-iterations',
      vus: Math.min(students.length, Number(__ENV.VUS || students.length)),
      iterations: 1,
      maxDuration: '10m',
    },
  },
  thresholds: {
    'http_req_duration{name:answer}': ['p(95)<150'],
    http_req_failed: ['rate<0.01'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max', 'count'],
};

function submit(me, item, response, headers) {
  return http.post(
    `${BASE}/api/me/worksheets/${me.worksheetId}/items/${item.id}/answer`,
    JSON.stringify({ response, timeMs: 3000 }),
    { headers, tags: { name: 'answer' } },
  );
}

export default function () {
  const me = students[exec.vu.idInTest - 1];
  const headers = { cookie: me.cookie, origin: ORIGIN, 'content-type': 'application/json' };
  // Students don't all click "Start" in the same second.
  sleep(Math.random() * 20);
  const res = http.get(`${BASE}/api/me/worksheets/${me.worksheetId}`, {
    headers,
    tags: { name: 'open worksheet' },
  });
  check(res, { 'worksheet opened': (r) => r.status === 200 });
  if (res.status !== 200) return;
  const items = res.json('worksheet.items');
  for (const item of items) {
    sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
    // Mostly right; about one in five wrong. A wrong guess the checker can't read comes back
    // "invalid" (nothing saved), and the student fixes it, like in the app.
    const right = me.answers[item.id];
    const response =
      Math.random() < 0.8
        ? right
        : item.input.type === 'multipleChoice'
          ? item.input.options.find((o) => o !== right)
          : `${right}1`;
    let answer = submit(me, item, response, headers);
    if (answer.status === 200 && answer.json('result') === 'invalid') {
      answer = submit(me, item, right, headers);
    }
    check(answer, { 'answer saved': (r) => r.status === 200 && r.json('result') === 'recorded' });
  }
  // No body, so no content-type (Fastify rejects an empty JSON body).
  const done = http.post(`${BASE}/api/me/worksheets/${me.worksheetId}/complete`, null, {
    headers: { cookie: me.cookie, origin: ORIGIN },
    tags: { name: 'complete' },
  });
  check(done, { 'worksheet completed': (r) => r.status === 200 });
}
