import { gradeLabel } from '@mathscript/shared';

// Select options for class forms.

export const GRADE_OPTIONS = Array.from({ length: 9 }, (_, g) => ({
  value: String(g),
  label: gradeLabel(g),
}));

const US_TIME_ZONES = [
  ['America/New_York', 'Eastern'],
  ['America/Chicago', 'Central'],
  ['America/Denver', 'Mountain'],
  ['America/Phoenix', 'Arizona'],
  ['America/Los_Angeles', 'Pacific'],
  ['America/Anchorage', 'Alaska'],
  ['Pacific/Honolulu', 'Hawaii'],
] as const;

/** US zones plus the browser's own zone (and the current value), labelled for people. */
export function timeZoneOptions(current?: string) {
  const options: { value: string; label: string }[] = US_TIME_ZONES.map(([value, name]) => ({
    value,
    label: `${name} (${value})`,
  }));
  for (const zone of [browserTimeZone(), current]) {
    if (zone && !options.some((o) => o.value === zone)) options.push({ value: zone, label: zone });
  }
  return options;
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  } catch {
    return 'America/New_York';
  }
}
