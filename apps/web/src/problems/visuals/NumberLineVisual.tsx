import type { Visual } from '@mathscript/generators';
import { tickLabel, ticks } from './layout';

type NumberLineSpec = Extract<Visual, { kind: 'numberLine' }>;

const GAP = 40;
const PAD = 24;
const Y = 60;

/** T5.11b: a number line with labelled ticks, points, and jump arcs. */
export function NumberLineVisual({ visual }: { visual: NumberLineSpec }) {
  const values = ticks(visual.min, visual.max, visual.step);
  const width = (values.length - 1) * GAP + PAD * 2;
  const xOf = (v: number) => PAD + ((v - visual.min) / visual.step) * GAP;
  const labels = visual.labels ?? 'all';
  const label = [
    `Number line from ${tickLabel(visual.min)} to ${tickLabel(visual.max)}`,
    visual.points?.length ? `points at ${visual.points.map(tickLabel).join(', ')}` : '',
    ...(visual.jumps ?? []).map((j) => `jump from ${tickLabel(j.from)} to ${tickLabel(j.to)}`),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} 96`}
      className="h-auto w-full"
      style={{ maxWidth: `${width * 1.4}px` }}
    >
      <defs>
        <marker
          id="nl-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0L10 5L0 10z" fill="#1e293b" />
        </marker>
        <marker
          id="nl-jump"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M0 0L10 5L0 10z" fill="#4f46e5" />
        </marker>
      </defs>
      <line
        x1={4}
        x2={width - 4}
        y1={Y}
        y2={Y}
        stroke="#1e293b"
        strokeWidth="2"
        markerStart="url(#nl-arrow)"
        markerEnd="url(#nl-arrow)"
      />
      {values.map((v, i) => {
        const show =
          labels === 'all' || (labels === 'ends' && (i === 0 || i === values.length - 1));
        return (
          <g key={v}>
            <line x1={xOf(v)} x2={xOf(v)} y1={Y - 7} y2={Y + 7} stroke="#1e293b" strokeWidth="2" />
            {show ? (
              <text x={xOf(v)} y={Y + 26} textAnchor="middle" fontSize="15" fill="#1e293b">
                {tickLabel(v)}
              </text>
            ) : null}
          </g>
        );
      })}
      {(visual.jumps ?? []).map((j, i) => {
        const x1 = xOf(j.from);
        const x2 = xOf(j.to);
        const h = Math.min(45, 14 + Math.abs(x2 - x1) / 4);
        return (
          <path
            key={i}
            d={`M${x1} ${Y - 4}Q${(x1 + x2) / 2} ${Y - 4 - h * 1.6} ${x2} ${Y - 4}`}
            fill="none"
            stroke="#4f46e5"
            strokeWidth="2.5"
            markerEnd="url(#nl-jump)"
          />
        );
      })}
      {(visual.points ?? []).map((p) => (
        <circle
          key={p}
          cx={xOf(p)}
          cy={Y}
          r={7}
          fill="#4f46e5"
          stroke="#1e293b"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
}
