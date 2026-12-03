import type { ObjectIcon } from '@mathscript/generators';

const OUTLINE = { stroke: '#1e293b', strokeWidth: 1.5 };

/** One countable object, drawn in a 40×40 box at (x, y). Dark outlines so it prints clearly. */
export function Icon({ icon, x, y }: { icon: ObjectIcon; x: number; y: number }) {
  return <g transform={`translate(${x + 2} ${y + 2})`}>{SHAPES[icon]}</g>;
}

const SHAPES: Record<ObjectIcon, React.ReactNode> = {
  apple: (
    <>
      <path
        d="M20 12c-6-5-16-2-16 9 0 9 7 16 11 16 2 0 3-1 5-1s3 1 5 1c4 0 11-7 11-16 0-11-10-14-16-9z"
        fill="#ef4444"
        {...OUTLINE}
      />
      <path d="M20 12c0-4 1-7 3-9" fill="none" {...OUTLINE} />
      <path d="M22 7c3-3 7-3 9-1-3 3-6 3-9 1z" fill="#22c55e" {...OUTLINE} />
    </>
  ),
  star: (
    <path
      d="M20 3l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z"
      fill="#facc15"
      {...OUTLINE}
      strokeLinejoin="round"
    />
  ),
  ball: (
    <>
      <circle cx="20" cy="20" r="16" fill="#3b82f6" {...OUTLINE} />
      <path
        d="M4 20c8-6 24-6 32 0M20 4c-6 8-6 24 0 32"
        fill="none"
        stroke="#e0f2fe"
        strokeWidth="2"
      />
    </>
  ),
  fish: (
    <>
      <path d="M30 20l9-8v16z" fill="#f97316" {...OUTLINE} strokeLinejoin="round" />
      <ellipse cx="17" cy="20" rx="15" ry="10" fill="#fb923c" {...OUTLINE} />
      <circle cx="9" cy="18" r="2" fill="#1e293b" />
    </>
  ),
  flower: (
    <>
      {[0, 72, 144, 216, 288].map((deg) => (
        <circle
          key={deg}
          cx="20"
          cy="9"
          r="7"
          fill="#f472b6"
          {...OUTLINE}
          transform={`rotate(${deg} 20 20)`}
        />
      ))}
      <circle cx="20" cy="20" r="6" fill="#fde047" {...OUTLINE} />
    </>
  ),
  car: (
    <>
      <path d="M3 27v-8l5-1 5-8h13l6 8 5 1v8z" fill="#a855f7" {...OUTLINE} strokeLinejoin="round" />
      <circle cx="11" cy="28" r="5" fill="#334155" {...OUTLINE} />
      <circle cx="29" cy="28" r="5" fill="#334155" {...OUTLINE} />
    </>
  ),
  dot: <circle cx="20" cy="20" r="13" fill="#4f46e5" {...OUTLINE} />,
};
