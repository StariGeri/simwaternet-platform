'use client';

import { format, formatDistanceToNowStrict } from 'date-fns';
import { useIsDark } from '@/hooks/use-is-dark';
import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { ProgressBar } from '@/components/jobs/ProgressBar';
import { useNow } from '@/hooks/use-now';
import { formatElapsed } from '@/lib/format';
import { formatFraction, formatRemaining, runProgress } from '@/lib/run-progress';
import { RunStatus, SimulationRun } from '@/types/simulation';

interface RunListProps {
  runs: SimulationRun[] | undefined;
  isLoading: boolean;
  error: string | null;
  activeRunId: string | null;
  /** Whether this user could start a simulation here. Only changes the empty text. */
  canRun: boolean;
  disabled?: boolean;
  onOpen: (run: SimulationRun) => void;
}

const STATUS: Record<RunStatus, { label: string; icon: typeof Clock; dark: string; light: string; spin?: boolean }> = {
  queued: { label: 'Queued', icon: Clock, dark: 'text-amber-300', light: 'text-amber-600' },
  started: { label: 'Running', icon: Loader2, dark: 'text-blue-300', light: 'text-blue-600', spin: true },
  finished: { label: 'Finished', icon: CheckCircle2, dark: 'text-green-400', light: 'text-green-600' },
  failed: { label: 'Failed', icon: AlertCircle, dark: 'text-red-400', light: 'text-red-600' },
};

/** Run dates are calendar days, so they are formatted without a time zone shift. */
const day = (date: string) => new Date(`${date}T00:00:00`);

export function formatRunPeriod(run: SimulationRun): string {
  const { start_date: start, end_date: end } = run.params;
  if (!start || !end) return 'Simulation';
  if (start === end) return format(day(start), 'LLL d, y');
  if (start.slice(0, 4) === end.slice(0, 4)) return `${format(day(start), 'LLL d')} - ${format(day(end), 'LLL d, y')}`;
  return `${format(day(start), 'LLL d, y')} - ${format(day(end), 'LLL d, y')}`;
}

export const RunList = ({ runs, isLoading, error, activeRunId, canRun, disabled = false, onOpen }: RunListProps) => {
  const isDark = useIsDark();
  // the clocks of the runs that have not ended
  const now = useNow();
  const muted = isDark ? 'text-white/60' : 'text-gray-500';

  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className={`h-12 w-full ${isDark ? 'bg-white/10' : 'bg-gray-200'}`} />
        <Skeleton className={`h-12 w-full ${isDark ? 'bg-white/10' : 'bg-gray-200'}`} />
      </div>
    );
  }

  if (error) {
    return <p className={`text-sm ${isDark ? 'text-red-400' : 'text-red-600'}`}>{error}</p>;
  }

  if (!runs || runs.length === 0) {
    return (
      <p className={`text-sm ${muted}`}>
        {canRun
          ? 'No simulations yet. Pick a period above to run the first one.'
          : 'No simulations yet. The owner of this city has to run one first.'}
      </p>
    );
  }

  return (
    <ul aria-label="Simulation runs" className="-mx-1 max-h-56 space-y-1 overflow-y-auto px-1">
      {runs.map((run) => {
        const status = STATUS[run.status] ?? STATUS.queued;
        const Icon = status.icon;
        const isActive = run.job_id === activeRunId;
        const opens = run.status !== 'failed';
        const anomalies = run.params.random_anomalies > 0 ? ` · ${run.params.random_anomalies} anomalies` : '';
        const unfinished = run.status === 'queued' || run.status === 'started';
        const progress = unfinished ? runProgress(run, now) : null;
        const label =
          progress?.phase === 'running'
            ? `${status.label} ${formatFraction(progress.fraction)}`
            : progress?.phase === 'saving'
              ? 'Saving'
              : status.label;

        return (
          <li key={run.job_id}>
            <button
              type="button"
              disabled={disabled || !opens || isActive}
              onClick={() => onOpen(run)}
              aria-current={isActive ? 'true' : undefined}
              className={`w-full rounded-md border px-3 py-2 text-left transition-colors disabled:cursor-default ${
                isActive
                  ? isDark ? 'border-cyan-400/60 bg-cyan-400/10' : 'border-cyan-500 bg-cyan-50'
                  : isDark ? 'border-white/10 enabled:hover:bg-white/10' : 'border-gray-200 enabled:hover:bg-gray-100'
              } ${!opens ? 'opacity-70' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`truncate text-sm font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>
                  {formatRunPeriod(run)}
                </span>
                <span className={`flex shrink-0 items-center gap-1 text-xs ${isDark ? status.dark : status.light}`}>
                  <Icon className={`h-3.5 w-3.5 ${status.spin ? 'animate-spin' : ''}`} />
                  {label}
                </span>
              </div>
              <div className={`mt-0.5 flex items-center justify-between gap-2 text-xs ${muted}`}>
                <span className="truncate">Max age {run.params.age ?? '?'} y{anomalies}</span>
                {unfinished ? (
                  <span className="shrink-0 tabular-nums" title="Time since it was started">
                    {progress?.phase === 'running' && progress.remainingMs !== null
                      ? `${formatRemaining(progress.remainingMs)} · `
                      : ''}
                    {formatElapsed(now - new Date(run.created_at).getTime())}
                  </span>
                ) : (
                  <span className="shrink-0">{formatDistanceToNowStrict(new Date(run.created_at), { addSuffix: true })}</span>
                )}
              </div>
              {progress && progress.phase !== 'queued' && (
                <ProgressBar
                  value={progress.phase === 'running' ? progress.fraction : null}
                  label={`Progress of the simulation of ${formatRunPeriod(run)}`}
                  className={`mt-1.5 ${isDark ? status.dark : status.light}`}
                  trackClassName={isDark ? 'bg-white/10' : 'bg-gray-200'}
                />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
};
