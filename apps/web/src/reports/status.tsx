import type { ProgressStatus } from '@mathscript/shared';
import { STATUS_INFO, STATUS_ORDER } from './format';

// Mastery statuses (T11.5, T11.6). Status colors never stand alone: each status has its own
// icon shape and a text label (status colors from the data-viz reference palette).

/** The status's icon on its color, as an SVG (decorative: always paired with a label). */
export function StatusIcon({ status, size = 20 }: { status: ProgressStatus; size?: number }) {
  const { fill, ink, ring } = STATUS_INFO[status];
  const stroke = { stroke: ink, strokeWidth: 2.2, fill: 'none', strokeLinecap: 'round' } as const;
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" className="shrink-0">
      <rect
        x="0.75"
        y="0.75"
        width="18.5"
        height="18.5"
        rx="5"
        fill={fill}
        stroke={ring}
        strokeWidth="1.5"
      />
      {status === 'mastered' ? (
        <path d="M5.5 10.5l3 3 6-7" {...stroke} strokeLinejoin="round" />
      ) : status === 'learning' ? (
        <circle cx="10" cy="10" r="3" fill={ink} />
      ) : status === 'needs_review' ? (
        <>
          <path d="M14.5 10a4.5 4.5 0 1 1-1.6-3.45" {...stroke} />
          <path d="M13.2 4.2v2.8h-2.8" {...stroke} strokeLinejoin="round" />
        </>
      ) : status === 'flagged' ? (
        <>
          <path d="M10 5v6" {...stroke} />
          <circle cx="10" cy="14.5" r="1.3" fill={ink} />
        </>
      ) : null}
    </svg>
  );
}

export function StatusBadge({ status }: { status: ProgressStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-slate-700">
      <StatusIcon status={status} size={18} />
      {STATUS_INFO[status].label}
    </span>
  );
}

export function StatusLegend({ className = '' }: { className?: string }) {
  return (
    <ul aria-label="Legend" className={`flex flex-wrap gap-x-4 gap-y-1 ${className}`}>
      {STATUS_ORDER.map((s) => (
        <li key={s}>
          <StatusBadge status={s} />
        </li>
      ))}
    </ul>
  );
}
