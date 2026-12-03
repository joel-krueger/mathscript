import { countNoun, nounForIcon, type Visual } from '@mathscript/generators';
import { CELL, gridLayout, scatterLayout, type Point } from './layout';
import { Icon } from './Icon';

type ObjectsSpec = Extract<Visual, { kind: 'objects' }>;

/** T5.11a: groups of countable objects, side by side, with an optional crossed-out tail. */
export function ObjectsVisual({ visual }: { visual: ObjectsSpec }) {
  const items: { icon: ObjectsSpec['groups'][number]['icon']; at: Point; crossed: boolean }[] = [];
  const dividers: number[] = [];
  let width = 0;
  let height = CELL;

  if (visual.arrangement === 'scattered') {
    const all = visual.groups.flatMap((g) => Array.from({ length: g.count }, () => g.icon));
    const layout = scatterLayout(all.length, visual.layoutSeed ?? 0);
    layout.points.forEach((at, i) => items.push({ icon: all[i]!, at, crossed: false }));
    width = layout.width;
    height = layout.height;
  } else {
    const perRow = visual.arrangement === 'array' ? 5 : 10;
    visual.groups.forEach((group, gi) => {
      // A gap of one cell between groups, with a dashed divider in the middle.
      if (gi > 0) {
        dividers.push(width + CELL / 2);
        width += CELL;
      }
      gridLayout(group.count, perRow, width).forEach((at) =>
        items.push({ icon: group.icon, at, crossed: false }),
      );
      width += Math.min(group.count, perRow) * CELL;
      height = Math.max(height, Math.ceil(group.count / perRow) * CELL);
    });
  }
  const crossedOut = Math.min(visual.crossedOut ?? 0, items.length);
  for (let i = items.length - crossedOut; i < items.length; i++) items[i]!.crossed = true;

  const label = visual.groups
    .map((g) => countNoun(g.count, nounForIcon(g.icon)))
    .join(' and ')
    .concat(crossedOut ? `, ${crossedOut} crossed out` : '');

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-4 -4 ${Math.max(width, CELL) + 8} ${height + 8}`}
      className="h-auto max-h-64 w-full"
      style={{ maxWidth: `${(Math.max(width, CELL) + 8) * 1.25}px` }}
    >
      {items.map(({ icon, at, crossed }, i) => (
        <g key={i}>
          <Icon icon={icon} x={at.x} y={at.y} />
          {crossed ? (
            <path
              d={`M${at.x + 4} ${at.y + 4}L${at.x + 40} ${at.y + 40}M${at.x + 40} ${at.y + 4}L${at.x + 4} ${at.y + 40}`}
              stroke="#0f172a"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          ) : null}
        </g>
      ))}
      {dividers.map((x) => (
        <line
          key={x}
          x1={x}
          x2={x}
          y1={4}
          y2={height - 4}
          stroke="#cbd5e1"
          strokeWidth="2"
          strokeDasharray="4 4"
        />
      ))}
    </svg>
  );
}
