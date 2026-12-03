import type { Visual } from '@mathscript/generators';

type TenFrameSpec = Extract<Visual, { kind: 'tenFrame' }>;

const BOX = 40;

/** T5.11c: one or two ten-frames, filled left to right, top row first. */
export function TenFrameVisual({ visual }: { visual: TenFrameSpec }) {
  const frames = visual.frames ?? (visual.filled > 10 ? 2 : 1);
  const frameWidth = BOX * 5;
  const gap = 24;
  const width = frames * frameWidth + (frames - 1) * gap;
  return (
    <svg
      role="img"
      aria-label={`${frames === 1 ? 'Ten-frame' : 'Two ten-frames'} with ${visual.filled} filled`}
      viewBox={`-2 -2 ${width + 4} ${BOX * 2 + 4}`}
      className="h-auto w-full"
      style={{ maxWidth: `${(width + 4) * 1.25}px` }}
    >
      {Array.from({ length: frames }, (_, f) => (
        <g key={f} transform={`translate(${f * (frameWidth + gap)} 0)`}>
          {Array.from({ length: 10 }, (_, i) => {
            const x = (i % 5) * BOX;
            const y = Math.floor(i / 5) * BOX;
            const filled = f * 10 + i < visual.filled;
            return (
              <g key={i}>
                <rect
                  x={x}
                  y={y}
                  width={BOX}
                  height={BOX}
                  fill="white"
                  stroke="#1e293b"
                  strokeWidth="2"
                />
                {filled ? (
                  <circle
                    cx={x + BOX / 2}
                    cy={y + BOX / 2}
                    r={14}
                    fill="#ef4444"
                    stroke="#1e293b"
                    strokeWidth="1.5"
                  />
                ) : null}
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}
