import { SimulationRun } from '@/types/simulation';

/** How far a simulation that has not ended has got, as the pages show it. */
export type RunProgress =
  | { phase: 'queued' }
  /** Computing: `fraction` of all hours done, the hour being computed now. */
  | { phase: 'running'; fraction: number; day: number; days: number; hour: number; remainingMs: number | null }
  /** Every hour is computed; the results are being stored. */
  | { phase: 'saving' };

const HOURS_PER_DAY = 24;

const daysOf = (run: SimulationRun) => {
  const { start_date: start, end_date: end } = run.params;
  if (!start || !end) return 1;
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
};

export function runProgress(run: SimulationRun, now: number): RunProgress {
  if (run.status !== 'started') return { phase: 'queued' };

  const total = run.hours_total ?? daysOf(run) * HOURS_PER_DAY;
  const done = Math.min(run.hours_done ?? 0, total);
  if (done >= total) return { phase: 'saving' };

  // the rate so far tells the rest, once there is a rate to go by
  const spent = run.started_at ? now - Date.parse(run.started_at) : null;
  const remainingMs = done > 0 && spent !== null && spent > 0 ? (spent / done) * (total - done) : null;

  return {
    phase: 'running',
    fraction: done / total,
    day: Math.floor(done / HOURS_PER_DAY) + 1,
    days: total / HOURS_PER_DAY,
    hour: done % HOURS_PER_DAY,
    remainingMs,
  };
}

/** "Day 2 of 3, 14:00", or "14:00" for a run of one day. */
export const formatRunMoment = (progress: Extract<RunProgress, { phase: 'running' }>) => {
  const hour = `${String(progress.hour).padStart(2, '0')}:00`;
  return progress.days > 1 ? `Day ${progress.day} of ${progress.days}, ${hour}` : hour;
};

/** "41%" */
export const formatFraction = (fraction: number) => `${Math.floor(fraction * 100)}%`;

/** "about 20 s left", "about 3 min left"; rounded, as it is only an estimate. */
export const formatRemaining = (milliseconds: number) => {
  const seconds = milliseconds / 1000;
  if (seconds < 10) return 'a few seconds left';
  if (seconds < 60) return `about ${Math.round(seconds / 5) * 5} s left`;
  return `about ${Math.round(seconds / 60)} min left`;
};
