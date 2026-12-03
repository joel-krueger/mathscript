import { useState } from 'react';
import type { ActivityWeek } from '@mathscript/shared';
import { percent } from './format';

// T11.4: problems per week, split into right and missed answers. One axis (problem count); the
// accuracy is in each bar's tooltip and the table view. Colors: data-viz reference slots 1–2,
// validated (orange is under 3:1 on white, so the table view and legend carry it too).

const RIGHT = '#257de0';
const MISSED = '#f47230';
const W = 640;
const H = 200;
const M = { top: 12, right: 8, bottom: 26, left: 34 };

const weekLabel = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** A rectangle with only its top corners rounded (data end), square at the baseline. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** A round, even axis maximum, so the midpoint tick is a whole number too. */
function niceMax(v: number) {
  if (v <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(v));
  const nice = Math.ceil(v / (step / 2)) * (step / 2);
  return nice % 2 ? nice + step / 2 : nice;
}

export function WeeklyChart({ weeks }: { weeks: ActivityWeek[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const max = niceMax(Math.max(0, ...weeks.map((w) => w.problems)));
  const innerW = W - M.left - M.right;
  const innerH = H - M.top - M.bottom;
  const band = innerW / Math.max(weeks.length, 1);
  const barW = Math.min(28, band * 0.6);
  const y = (v: number) => M.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const total = weeks.reduce((n, w) => n + w.problems, 0);
  const right = weeks.reduce((n, w) => n + w.correct, 0);
  const hovered = active === null ? null : weeks[active];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul aria-label="Legend" className="flex gap-4 text-sm text-slate-600">
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-sm" style={{ background: RIGHT }} />
            Right
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-sm" style={{ background: MISSED }} />
            Missed
          </li>
        </ul>
        <button
          type="button"
          onClick={() => setAsTable((t) => !t)}
          className="text-sm font-semibold text-indigo-700 hover:underline print:hidden"
          aria-pressed={asTable}
        >
          {asTable ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {asTable ? (
        <table className="mt-3 w-full text-left text-sm tabular-nums">
          <caption className="sr-only">Problems per week</caption>
          <thead className="text-slate-500">
            <tr>
              <th scope="col" className="py-1 font-semibold">
                Week of
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                Problems
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                Right
              </th>
              <th scope="col" className="py-1 text-right font-semibold">
                Accuracy
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {weeks.map((w) => (
              <tr key={w.weekStart}>
                <th scope="row" className="py-1 font-normal">
                  {weekLabel(w.weekStart)}
                </th>
                <td className="py-1 text-right">{w.problems}</td>
                <td className="py-1 text-right">{w.correct}</td>
                <td className="py-1 text-right">
                  {percent(w.problems ? w.correct / w.problems : null)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="relative mt-2">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label={`Problems per week for the last ${weeks.length} weeks: ${total} in all, ${right} right (${percent(total ? right / total : null)}).`}
            onMouseLeave={() => setActive(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={M.left}
                  x2={W - M.right}
                  y1={y(t)}
                  y2={y(t)}
                  stroke={t === 0 ? '#c2c2c2' : '#e7e7e7'}
                  strokeWidth="1"
                />
                <text
                  x={M.left - 6}
                  y={y(t)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fontSize="11"
                  fill="#666666"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {t}
                </text>
              </g>
            ))}
            {weeks.map((w, i) => {
              const x = M.left + band * i + (band - barW) / 2;
              const missed = w.problems - w.correct;
              const rightTop = y(w.correct);
              const gap = w.correct && missed ? 2 : 0;
              return (
                <g key={w.weekStart} opacity={active === null || active === i ? 1 : 0.45}>
                  {w.correct ? (
                    <path
                      d={
                        missed
                          ? `M${x},${y(0)}V${rightTop}H${x + barW}V${y(0)}Z`
                          : topRounded(x, rightTop, barW, y(0) - rightTop, 4)
                      }
                      fill={RIGHT}
                    />
                  ) : null}
                  {missed ? (
                    <path
                      d={topRounded(x, y(w.problems), barW, rightTop - y(w.problems) - gap, 4)}
                      fill={MISSED}
                    />
                  ) : null}
                  {i % Math.ceil(weeks.length / 6) === 0 || i === weeks.length - 1 ? (
                    <text
                      x={x + barW / 2}
                      y={H - 8}
                      textAnchor="middle"
                      fontSize="11"
                      fill="#666666"
                    >
                      {weekLabel(w.weekStart)}
                    </text>
                  ) : null}
                  <rect
                    x={M.left + band * i}
                    y={M.top}
                    width={band}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setActive(i)}
                  />
                </g>
              );
            })}
          </svg>
          {hovered && active !== null ? (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-white px-3 py-2 text-sm whitespace-nowrap shadow-lg ring-1 ring-slate-200"
              style={{ left: `${((M.left + band * (active + 0.5)) / W) * 100}%` }}
            >
              <p className="font-semibold text-slate-800">Week of {weekLabel(hovered.weekStart)}</p>
              <p className="text-slate-600 tabular-nums">
                {hovered.problems} problems · {hovered.correct} right ·{' '}
                {percent(hovered.problems ? hovered.correct / hovered.problems : null)}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
