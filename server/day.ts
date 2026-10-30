/**
 * Daily boards. Each day gets a fresh board next to the all-time one, and the
 * day turns over at midnight in one fixed time zone, so every Region agrees on
 * which day a run belongs to. Malmö time by default, for Øredev.
 */
export const DEFAULT_DAILY_TIME_ZONE = 'Europe/Stockholm';

/** Daily entries are deleted by the table's TTL a week after their day. */
export const DAILY_KEEP_SECONDS = 8 * 86_400;

export type Period = 'all' | 'today';

/** Reads ?period=. Missing means all time; anything unknown is an error. */
export function parsePeriod(raw: string | undefined): Period | null {
  if (raw === undefined || raw === 'all') return 'all';
  if (raw === 'today') return 'today';
  return null;
}

/** Throws a RangeError for a time zone the runtime does not know, so a bad setting fails at start. */
export function dayFormatter(timeZone: string): (t: number) => string {
  // en-CA formats dates as YYYY-MM-DD.
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (t) => fmt.format(t);
}
