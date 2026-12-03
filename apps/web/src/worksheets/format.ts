import type { WorksheetSource, WorksheetStatus } from '@mathscript/shared';

// Labels shared by the worksheet pages.

export const STATUS_LABEL: Record<WorksheetStatus, string> = {
  assigned: 'Not started',
  in_progress: 'In progress',
  completed: 'Done',
  cancelled: 'Cancelled',
};

export const SOURCE_LABEL: Record<WorksheetSource, string> = {
  skill: 'Chosen skills',
  adaptive: 'Adaptive',
  placement: 'Placement',
};

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export const formatSeconds = (ms: number | null) =>
  ms === null ? '—' : `${Math.max(1, Math.round(ms / 1000))} s`;

/** A date input's value ("2026-12-10") as the end of that day in the browser's time zone. */
export const endOfDayIso = (date: string) => new Date(`${date}T23:59:00`).toISOString();
