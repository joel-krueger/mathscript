import type { Visual } from '@mathscript/generators';

type BaseTenSpec = Extract<Visual, { kind: 'baseTen' }>;

const U = 9; // one unit cube
const FILL = '#bfdbfe';
const LINE = { stroke: '#1e293b', strokeWidth: 1 };

/** T5.11c: base-ten blocks: flats (100), rods (10), and unit cubes, left to right. */
export function BaseTenVisual({ visual }: { visual: BaseTenSpec }) {
  const flat = U * 10;
  const parts: React.ReactNode[] = [];
  let x = 0;
  for (let i = 0; i < visual.hundreds; i++, x += flat + 8) {
    parts.push(
      <g key={`h${i}`} transform={`translate(${x} 0)`}>
        <rect width={flat} height={flat} fill={FILL} {...LINE} strokeWidth={2} />
        {Array.from({ length: 9 }, (_, k) => (
          <g key={k}>
            <line x1={(k + 1) * U} x2={(k + 1) * U} y1={0} y2={flat} {...LINE} />
            <line y1={(k + 1) * U} y2={(k + 1) * U} x1={0} x2={flat} {...LINE} />
          </g>
        ))}
      </g>,
    );
  }
  if (visual.hundreds) x += 8;
  for (let i = 0; i < visual.tens; i++, x += U + 5) {
    parts.push(
      <g key={`t${i}`} transform={`translate(${x} 0)`}>
        <rect width={U} height={flat} fill={FILL} {...LINE} strokeWidth={2} />
        {Array.from({ length: 9 }, (_, k) => (
          <line key={k} x1={0} x2={U} y1={(k + 1) * U} y2={(k + 1) * U} {...LINE} />
        ))}
      </g>,
    );
  }
  if (visual.tens) x += 12;
  // Ones in columns of 5 from the bottom, so 7 reads as 5 + 2.
  for (let i = 0; i < visual.ones; i++) {
    const col = Math.floor(i / 5);
    const row = i % 5;
    parts.push(
      <rect
        key={`o${i}`}
        x={x + col * (U + 4)}
        y={flat - (row + 1) * (U + 3)}
        width={U}
        height={U}
        fill={FILL}
        {...LINE}
        strokeWidth={1.5}
      />,
    );
  }
  if (visual.ones) x += Math.ceil(visual.ones / 5) * (U + 4);
  const width = Math.max(x, U);
  const label = `Base-ten blocks: ${visual.hundreds} hundreds, ${visual.tens} tens, ${visual.ones} ones`;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-2 -2 ${width + 4} ${flat + 4}`}
      className="h-auto w-full"
      style={{ maxWidth: `${(width + 4) * 1.6}px` }}
    >
      {parts}
    </svg>
  );
}
